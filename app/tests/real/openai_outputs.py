"""Tests JSON outputs and tool calls of a running app against OpenAI's documentation, with the official Python client.

pip install openai, then: python tests/real/openai_outputs.py <model id> [app address]
Checked with developers.openai.com/api/docs/guides/structured-outputs and .../function-calling of 2026-12-26, and with the
types of the openai package, which are made from OpenAI's specification.
"""
import json
import re
import sys
import traceback
import urllib.request
from enum import Enum
from typing import List, Optional

import openai
from openai import OpenAI, pydantic_function_tool
from pydantic import BaseModel

MODEL = sys.argv[1]
APP = sys.argv[2] if len(sys.argv) > 2 else "http://127.0.0.1:41734"
bad = 0


def app(name, *args):
    request = urllib.request.Request(f"{APP}/app/call/{name}", json.dumps(args).encode(), {"Content-Type": "application/json"})
    return json.load(urllib.request.urlopen(request, timeout=180)).get("result")


def check(work):
    global bad
    name = work.__doc__
    try:
        print("ok  ", name, "|", str(work()).replace("\n", " ")[:150])
    except Exception as error:  # Every failure is shown, and the rest still runs.
        bad += 1
        line = next((t.lineno for t in reversed(traceback.extract_tb(error.__traceback__)) if t.filename == __file__ and t.name == "_"), 0)
        print("FAIL", name, "| line", line, type(error).__name__, str(error).replace("\n", " ")[:400])


settings = app("settings")
app("load", MODEL)
client = OpenAI(base_url=f"http://127.0.0.1:{settings['port']}/v1", api_key=settings["key"], max_retries=0, timeout=40)
QUIET = {"extra_body": {"chat_template_kwargs": {"enable_thinking": False}}}
OFF = {"reasoning": {"effort": "none"}}


def chat(content, **more):
    messages = content if isinstance(content, list) else [{"role": "user", "content": content}]
    return client.chat.completions.create(model=MODEL, messages=messages, temperature=0, **QUIET, **more)


def respond(content, **more):
    return client.responses.create(model=MODEL, input=content, temperature=0, **OFF, **more)


def obj(**properties):
    return {"type": "object", "properties": properties, "required": list(properties), "additionalProperties": False}


text = {"type": "string"}
PLACE = obj(city=text, country=text)
WEATHER = {"name": "get_weather", "description": "Get the current weather in a city", "strict": True, "parameters": obj(city=text)}
TIME = {"name": "get_time", "description": "Get the local time in a city", "strict": True, "parameters": obj(city=text)}
chat_tools = [{"type": "function", "function": f} for f in (WEATHER, TIME)]
tools = [{"type": "function", **f} for f in (WEATHER, TIME)]
OSLO = "What is the weather in Oslo right now?"
BOTH = "What is the weather in Oslo and in Rome right now? Look up both at once."


# --- JSON by schema ---
def both(prompt, schema, **more):
    """The same schema through both APIs."""
    a = chat(prompt, response_format={"type": "json_schema", "json_schema": {"name": "answer", "strict": True, "schema": schema}}, **more)
    b = respond(prompt, text={"format": {"type": "json_schema", "name": "answer", "strict": True, "schema": schema}}, **more)
    assert a.choices[0].finish_reason == "stop" and b.status == "completed", (a.choices[0].finish_reason, b.status)
    return json.loads(a.choices[0].message.content), json.loads(b.output_text)


@check
def _():
    "schema: keys in their order"
    found = both("Tell me about Paris.", obj(country=text, city=text, population={"type": "integer"}, capital={"type": "boolean"}))
    for f in found:
        assert list(f) == ["country", "city", "population", "capital"] and isinstance(f["population"], int) and f["capital"] is True, f
    return found


@check
def _():
    "schema: enum, list with sizes, range, null"
    schema = obj(mood={"type": "string", "enum": ["good", "bad"]}, words={"type": "array", "items": text, "minItems": 2, "maxItems": 3},
                 score={"type": "integer", "minimum": 1, "maximum": 5}, author={"type": ["string", "null"]})
    found = both("Review: 'Lovely food, slow service.' No author is known. Give the mood, some words of it and a score.", schema)
    for f in found:
        assert f["mood"] in ("good", "bad") and 2 <= len(f["words"]) <= 3 and 1 <= f["score"] <= 5 and (f["author"] is None or isinstance(f["author"], str)), f
    return found


@check
def _():
    "schema: pattern and date"
    found = both("Invoice number AB-1234 was paid on 2026-03-05.", obj(number={"type": "string", "pattern": "^[A-Z]{2}-[0-9]{4}$"}, paid={"type": "string", "format": "date"}))
    for f in found:
        assert f == {"number": "AB-1234", "paid": "2026-03-05"}, f
    return found


@check
def _():
    "schema: $defs, anyOf and recursion"
    schema = {**obj(first={"$ref": "#/$defs/node"}), "$defs": {"node": obj(value={"type": "integer"}, next={"anyOf": [{"$ref": "#/$defs/node"}, {"type": "null"}]})}}
    found = both("Write the numbers 1, 2, 3 as a linked list. The last one has no next.", schema)
    for f in found:
        values, node = [], f["first"]
        while node:
            values.append(node["value"])
            node = node["next"]
        assert values == [1, 2, 3], f
    return found[0]


class Kind(str, Enum):
    fruit = "fruit"
    vegetable = "vegetable"


class Food(BaseModel):
    name: str
    kind: Kind
    colour: Optional[str]


class Foods(BaseModel):
    foods: List[Food]


FOODS = "List a carrot and a banana."


@check
def _():
    "schema from a Python class (parse)"
    a = client.chat.completions.parse(model=MODEL, messages=[{"role": "user", "content": FOODS}], response_format=Foods, **QUIET).choices[0].message
    b = client.responses.parse(model=MODEL, input=FOODS, text_format=Foods, **OFF)
    assert a.refusal is None and len(a.parsed.foods) == 2 and len(b.output_parsed.foods) == 2, (a, b)
    return b.output_parsed


@check
def _():
    "schema from a Python class, streamed"
    with client.chat.completions.stream(model=MODEL, messages=[{"role": "user", "content": FOODS}], response_format=Foods, **QUIET) as stream:
        a = [e.type for e in stream]
        first = stream.get_final_completion().choices[0].message.parsed
    with client.responses.stream(model=MODEL, input=FOODS, text_format=Foods, **OFF) as stream:
        b = [e.type for e in stream]
        second = stream.get_final_response().output_parsed
    assert "content.delta" in a and b.count("response.output_text.delta") > 5 and b[-1] == "response.completed", (a, b)
    assert len(first.foods) == len(second.foods) == 2, (first, second)
    return len(a), len(b)


@check
def _():
    "schema with thinking first"
    a = client.chat.completions.create(model=MODEL, messages=[{"role": "user", "content": "Capital of France?"}], response_format={"type": "json_schema", "json_schema": {"name": "p", "schema": PLACE}})
    b = client.responses.create(model=MODEL, input="Capital of France?", text={"format": {"type": "json_schema", "name": "p", "schema": PLACE}})
    return json.loads(a.choices[0].message.content), json.loads(b.output_text)


@check
def _():
    "JSON mode"
    ask = "Give the city and the country of the Eiffel Tower as JSON."
    return json.loads(chat(ask, response_format={"type": "json_object"}).choices[0].message.content), json.loads(respond(ask, text={"format": {"type": "json_object"}}).output_text)


@check
def _():
    "cut off by the limit"
    ask = "Tell me about ten cities."
    schema = obj(cities={"type": "array", "items": PLACE, "minItems": 10})
    a = chat(ask, response_format={"type": "json_schema", "json_schema": {"name": "c", "schema": schema}}, max_completion_tokens=20).choices[0].finish_reason
    b = respond(ask, text={"format": {"type": "json_schema", "name": "c", "schema": schema}}, max_output_tokens=20)
    assert a == "length" and b.status == "incomplete" and b.incomplete_details.reason == "max_output_tokens", (a, b.status, b.incomplete_details)
    last = list(respond(ask, max_output_tokens=20, stream=True))[-1]
    assert last.type == "response.incomplete" and last.response.status == "incomplete", (last.type, last.response.status)
    return a, b.status


@check
def _():
    "a wrong schema is refused"
    wrong = {"type": "object", "properties": {"a": {"$ref": "#/$defs/missing"}}, "required": ["a"]}
    said = []
    for work in (lambda: chat("x", response_format={"type": "json_schema", "json_schema": {"name": "x", "schema": wrong}}), lambda: respond("x", text={"format": {"type": "json_schema", "name": "x", "schema": wrong}}),
                 lambda: chat("x", response_format={"type": "nonsense"}), lambda: respond("x", text={"format": {"type": "nonsense"}})):
        try:
            work()
        except openai.BadRequestError as error:
            said.append(error.body["message"][:60])
        else:
            raise AssertionError(f"number {len(said) + 1} was accepted")
    return said


# --- Tools ---
def calls_of(answer):
    return [(c.name, json.loads(c.arguments)) for c in answer.output if c.type == "function_call"]


@check
def _():
    "tool call: shape in chat"
    choice = chat(OSLO, tools=chat_tools).choices[0]
    [call] = choice.message.tool_calls
    assert choice.finish_reason == "tool_calls" and call.type == "function" and call.id and json.loads(call.function.arguments) == {"city": "Oslo"}, choice
    return call


@check
def _():
    "tool call: shape in Responses"
    answer = respond(OSLO, tools=tools)
    [call] = [o for o in answer.output if o.type == "function_call"]
    assert call.id and call.call_id and call.id != call.call_id and call.status == "completed" and answer.status == "completed", answer
    assert calls_of(answer) == [("get_weather", {"city": "Oslo"})], answer.output
    return call


@check
def _():
    "tool result, chat"
    messages = [{"role": "user", "content": OSLO}]
    message = chat(messages, tools=chat_tools).choices[0].message
    messages += [message, {"role": "tool", "tool_call_id": message.tool_calls[0].id, "content": '{"celsius": -4, "sky": "snow"}'}]
    said = chat(messages, tools=chat_tools).choices[0].message.content
    assert re.search("snow", said) and "4" in said, said
    return said


@check
def _():
    "tool result, Responses, with the whole list"
    items = [{"role": "user", "content": OSLO}]
    first = client.responses.create(model=MODEL, input=items, tools=tools)
    items += first.output
    items.append({"type": "function_call_output", "call_id": next(o for o in first.output if o.type == "function_call").call_id, "output": '{"celsius": -4, "sky": "snow"}'})
    said = client.responses.create(model=MODEL, input=items, tools=tools).output_text
    assert "snow" in said, said
    return said


@check
def _():
    "tool result, Responses, with previous_response_id and a list as output"
    first = respond(OSLO, tools=tools)
    said = respond([{"type": "function_call_output", "call_id": first.output[-1].call_id, "output": [{"type": "input_text", "text": "-4 degrees, snow"}]}], previous_response_id=first.id, tools=tools).output_text
    assert "snow" in said, said
    return said


@check
def _():
    "several calls at once, and results for each"
    messages = [{"role": "user", "content": BOTH}]
    message = chat(messages, tools=chat_tools, parallel_tool_calls=True).choices[0].message
    cities = [json.loads(c.function.arguments)["city"] for c in message.tool_calls]
    assert cities == ["Oslo", "Rome"] and len({c.id for c in message.tool_calls}) == 2, cities
    messages += [message] + [{"role": "tool", "tool_call_id": c.id, "content": f"{degrees} degrees"} for c, degrees in zip(message.tool_calls, (-4, 17))]
    said = chat(messages, tools=chat_tools).choices[0].message.content
    assert "4" in said and "17" in said, said
    answer = respond(BOTH, tools=tools, parallel_tool_calls=True)
    assert len(calls_of(answer)) == 2, answer.output
    return said


@check
def _():
    "parallel_tool_calls off"
    a = chat(BOTH, tools=chat_tools, parallel_tool_calls=False).choices[0].message.tool_calls
    b = calls_of(respond(BOTH, tools=tools, parallel_tool_calls=False))
    assert len(a) == len(b) == 1, (a, b)
    return b


@check
def _():
    "tool_choice none, required, one function"
    a = chat(OSLO, tools=chat_tools, tool_choice="none").choices[0]
    b = respond(OSLO, tools=tools, tool_choice="none")
    assert not a.message.tool_calls and a.finish_reason == "stop" and not calls_of(b) and b.output_text, (a, b.output)
    a = chat("Hello!", tools=chat_tools, tool_choice="required").choices[0].message.tool_calls
    b = calls_of(respond("Hello!", tools=tools, tool_choice="required"))
    assert a and b, (a, b)
    a = chat(OSLO, tools=chat_tools, tool_choice={"type": "function", "function": {"name": "get_time"}}).choices[0]
    b = calls_of(respond(OSLO, tools=tools, tool_choice={"type": "function", "name": "get_time"}))
    assert [c.function.name for c in a.message.tool_calls] == ["get_time"] and [n for n, _ in b] == ["get_time"], (a, b)
    return b


@check
def _():
    "tool_choice allowed_tools"
    a = chat(OSLO, tools=chat_tools, tool_choice={"type": "allowed_tools", "allowed_tools": {"mode": "required", "tools": [{"type": "function", "function": {"name": "get_time"}}]}}).choices[0].message.tool_calls
    b = calls_of(respond(OSLO, tools=tools, tool_choice={"type": "allowed_tools", "mode": "required", "tools": [{"type": "function", "name": "get_time"}]}))
    assert {c.function.name for c in a} == {"get_time"} and {n for n, _ in b} == {"get_time"}, (a, b)
    return b


@check
def _():
    "a tool that does not exist is refused"
    said = []
    for work in (lambda: chat(OSLO, tools=chat_tools, tool_choice={"type": "function", "function": {"name": "nope"}}), lambda: respond(OSLO, tools=tools, tool_choice={"type": "function", "name": "nope"})):
        try:
            work()
        except openai.BadRequestError as error:
            said.append(error.body["message"][:80])
    assert len(said) == 2, said
    return said


@check
def _():
    "arguments keep to the schema"
    f = {"name": "book", "description": "Book a table", "strict": True, "parameters": obj(people={"type": "integer"}, place={"type": "string", "enum": ["inside", "outside"]}, note={"type": ["string", "null"]})}
    ask = "Book a table for four people on the terrace outside."
    a = json.loads(chat(ask, tools=[{"type": "function", "function": f}]).choices[0].message.tool_calls[0].function.arguments)
    [(_, b)] = calls_of(respond(ask, tools=[{"type": "function", **f}]))
    for x in (a, b):
        assert set(x) == {"people", "place", "note"} and x["people"] == 4 and x["place"] == "outside", x
    return a


@check
def _():
    "streamed tool call, chat"
    calls, reason = {}, None
    for chunk in chat(BOTH, tools=chat_tools, parallel_tool_calls=True, stream=True):
        for choice in chunk.choices:
            reason = choice.finish_reason or reason
            for c in choice.delta.tool_calls or []:
                if c.index not in calls:
                    assert c.id and c.type == "function" and c.function.name, c
                    calls[c.index] = ""
                calls[c.index] += c.function.arguments or ""
    assert reason == "tool_calls" and [json.loads(c)["city"] for c in calls.values()] == ["Oslo", "Rome"], (reason, calls)
    return calls


@check
def _():
    "streamed tool call, Responses: order of the events"
    events = list(respond(OSLO, tools=tools, stream=True))
    order = [t for i, t in enumerate(e.type for e in events) if not i or events[i - 1].type != t]
    want = ["response.output_item.added", "response.function_call_arguments.delta", "response.function_call_arguments.done", "response.output_item.done", "response.completed"]
    assert order[-5:] == want and order[0] == "response.created", order
    numbers = [getattr(e, "sequence_number", None) for e in events]
    assert numbers == list(range(numbers[0], numbers[0] + len(events))) if numbers[0] is not None else False, f"sequence_number: {numbers[:5]}"
    added, done = next(e for e in events if e.type == want[0] and e.item.type == "function_call"), events[-2]
    deltas = [e for e in events if e.type == want[1]]
    finished = events[-3]
    assert added.item.arguments == "" and json.loads(done.item.arguments) == {"city": "Oslo"} and finished.arguments == "".join(d.delta for d in deltas) == done.item.arguments, (added, finished, done)
    assert {d.item_id for d in deltas} == {added.item.id} == {done.item.id} == {finished.item_id} and {d.output_index for d in deltas} == {added.output_index}, (added, deltas[0])
    return order


@check
def _():
    "tools from a Python class"
    class Search(BaseModel):
        """Search the shop"""
        words: str
        most: int
    message = client.chat.completions.parse(model=MODEL, messages=[{"role": "user", "content": "Search the shop for red shoes, at most 5 results."}], tools=[pydantic_function_tool(Search)], **QUIET).choices[0].message
    found = message.tool_calls[0].function.parsed_arguments
    assert isinstance(found, Search) and found.most == 5, found
    return found


@check
def _():
    "schema and tools in one request"
    shape = {"type": "json_schema", "json_schema": {"name": "p", "strict": True, "schema": PLACE}}
    flat = {"format": {"type": "json_schema", "name": "p", "strict": True, "schema": PLACE}}
    a = chat(OSLO, tools=chat_tools, response_format=shape).choices[0]
    b = respond(OSLO, tools=tools, text=flat)
    assert a.finish_reason == "tool_calls" and a.message.tool_calls and calls_of(b), (a, b.output)
    a = chat("Which city is the capital of France?", tools=chat_tools, response_format=shape).choices[0]
    b = respond("Which city is the capital of France?", tools=tools, text=flat)
    found = json.loads(a.message.content), json.loads(b.output_text)
    assert all(set(f) == {"city", "country"} for f in found) and a.finish_reason == "stop", found
    c = "".join(x.choices[0].delta.content or "" for x in chat("Which city is the capital of France?", tools=chat_tools, response_format=shape, stream=True) if x.choices)
    d = "".join(e.delta for e in respond("Which city is the capital of France?", tools=tools, text=flat, stream=True) if e.type == "response.output_text.delta")
    assert set(json.loads(c)) == set(json.loads(d)) == {"city", "country"}, (c, d)
    e = [x for x in chat(OSLO, tools=chat_tools, response_format=shape, stream=True) if x.choices and x.choices[0].delta.tool_calls]
    f = [x for x in respond(OSLO, tools=tools, text=flat, stream=True) if x.type == "response.function_call_arguments.done"]
    assert e and f, (e, f)
    return found


@check
def _():
    "schema for the answer after a tool result"
    messages = [{"role": "user", "content": OSLO}]
    message = chat(messages, tools=chat_tools).choices[0].message
    messages += [message, {"role": "tool", "tool_call_id": message.tool_calls[0].id, "content": '{"celsius": -4}'}]
    schema = obj(city=text, celsius={"type": "integer"})
    found = json.loads(chat(messages, tools=chat_tools, response_format={"type": "json_schema", "json_schema": {"name": "w", "schema": schema}}).choices[0].message.content)
    assert found == {"city": "Oslo", "celsius": -4}, found
    return found


@check
def _():
    "earlier answers written as simple messages"
    said = respond([{"role": "user", "content": "My cat is called Pixel."}, {"role": "assistant", "content": "A lovely name."}, {"role": "user", "content": "What is my cat called? One word."}]).output_text
    assert "Pixel" in said, said
    return said


@check
def _():
    "custom tools, which take plain text"
    tool = {"type": "custom", "name": "run_python", "description": "Runs Python code. Send the code as plain text."}
    try:
        answer = respond("Use run_python to print hello.", tools=[tool], tool_choice="required")
    except openai.BadRequestError as error:
        assert "custom" in error.body["message"] or "function" in error.body["message"], error.body
        return "refused: " + error.body["message"]
    [call] = [o for o in answer.output if o.type == "custom_tool_call"]
    assert "print" in call.input, call
    return call.input


app("unload")
print("\nAll right" if not bad else f"\n{bad} failed")
sys.exit(bool(bad))
