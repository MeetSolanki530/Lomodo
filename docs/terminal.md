# Terminal

The setup adds the `lomodo` command.

| Command | What it does |
| --- | --- |
| `lomodo pull unsloth/gemma-4-E2B-it-GGUF:Q3_K_M` | Download a model from Hugging Face |
| `lomodo list`, `lomodo show gemma-4` | The models on your PC, and the details of one |
| `lomodo run gemma-4` | Chat in the terminal |
| `lomodo run gemma-4 "Why do onions make me cry?"` | Get one answer |
| `lomodo talk lfm3-omni` | Call a model with your microphone |
| `lomodo agents` | Your agents |
| `lomodo run agent/boat-keeper` | Chat with an agent. It shows the tools it uses, and asks before some of them |
| `lomodo characters`, `lomodo run character/captain-ada` | Your characters, and a chat with one |
| `lomodo skills`, `lomodo run gemma-4 "/short-mail ..."` | Your skills, and a question with one |
| `lomodo serve` | Run the API without a window |
| `lomodo load gemma-4`, `lomodo unload` | Load a model, or free the memory |
| `lomodo status` | What is loaded, and the memory in use |
| `lomodo rm gemma-4` | Delete a model |
| `lomodo colour` | Choose the colour of the text |

Answers are shown with colours, tables and highlighted code. If a program reads the output, it gets plain text.

![A list of models and an answer from Gemma 4 in the terminal, with code and a table](terminal.png)
