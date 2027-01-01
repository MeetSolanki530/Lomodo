"""Makes and changes images through the API with the official Python client, in every form that it has for them.

pip install openai, then: python tests/real/openai_images.py <address with /v1> <key> <image model> [size]
"""
import base64
import io
import sys

import openai
from openai import OpenAI

address, key, model = sys.argv[1:4]
size = sys.argv[4] if len(sys.argv) > 4 else "512x512"
client = OpenAI(base_url=address, api_key=key, timeout=300, max_retries=0)
more = {"extra_body": {"steps": 4, "seed": 5}}
results = []


def check(name, good, said=""):
    results.append(good)
    print("ok  " if good else "FAIL", name, said)


def refused(name, code, **body):
    try:
        client.images.generate(model=model, prompt="x", **body)
        check(name, False, "was accepted")
    except openai.APIStatusError as error:
        check(name, error.code == code, f"{error.status_code} {error.code}: {error.message[:90]}")


def kind(data):
    return "png" if data[:4] == b"\x89PNG" else "jpeg" if data[:2] == b"\xff\xd8" else "webp" if data[8:12] == b"WEBP" else "?"


check("model list", any(m.id == model for m in client.models.list()))
one = client.images.generate(model=model, prompt="A harbour", size=size, **more)
picture = base64.b64decode(one.data[0].b64_json)
check("an image", kind(picture) == "png" and one.size == size, f"{one.size}, {len(picture)} bytes")
two = client.images.generate(model="gpt-image-2.6-flare", prompt="A harbour", size=size, n=2, quality="low", output_format="jpeg", output_compression=70, **more)
check("two as JPEG, by a name of OpenAI", len(two.data) == 2, kind(base64.b64decode(two.data[0].b64_json)))
events = list(client.images.generate(model=model, prompt="slowly a harbour", size=size, stream=True, partial_images=2, **more))
check("streamed", events[-1].type == "image_generation.completed" and len(events) in (2, 3),  # A fast card is done before the second early version, as with OpenAI.
      [e.type.split(".")[1] for e in events])
file = io.BytesIO(picture)
file.name = "harbour.png"
edit = client.images.edit(model=model, image=file, prompt="The same in snow", size=size, extra_body={"steps": 4, "strength": 0.6})
check("changed", bool(edit.data[0].b64_json), edit.size)
refused("a size that is too large", "invalid_size", size="9999x9999")
refused("a quality that does not exist", "invalid_value", quality="best")
refused("an address as the answer", "unsupported_format", response_format="url")
print(f"{sum(results)} of {len(results)}")
sys.exit(not all(results))
