# Tools for AI agents

The [MCP extension](https://github.com/Wailscord/mcp-extension) lets AI agents use Discord through Wailscord. Any other extension can add tools to it. Declare them in the manifest:

```json
"tools": [
  {
    "name": "read_note",
    "title": "Read note",
    "description": "Returns the user's note about a channel.",
    "class": "read",
    "input": {
      "type": "object",
      "required": ["channel_id"],
      "properties": {
        "channel_id": { "type": "string", "description": "Channel ID" }
      }
    },
    "references": [{ "argument": "channel_id", "kind": "channel" }]
  }
]
```

Then run them in the backend:

```go
h.HandleTools(func(ctx context.Context, call sdk.ToolCall) (any, error) {
	channel := call.Targets[0].IDs[0]
	return notes[channel], nil
})
```

Without a backend, set `"frontend": true` on the tool and run it in the frontend:

```ts
ctx.tools.handle("read_note", ({ targets }) => notes.get(targets[0].ids[0]));
```

It can return a promise. If it throws, the agent gets the message of the error. Such a tool works only while the window is loaded, so use a backend for anything that has to run without it.

Agents see the tool as `<extension ID>_<name>`, with every dot in the ID written as `_`. The whole name can have at most 64 characters, because AI clients accept no more.

| Field | Meaning |
|---|---|
| `name` | Lowercase letters, digits and `_`, at most 40 characters |
| `title`, `description` | What the tool does. Agents choose tools by this text. |
| `class` | `read`, `write` or `destructive` |
| `input` | The arguments as [JSON Schema](https://json-schema.org) |
| `references` | Which arguments are IDs of Discord objects |

## References

People decide per token which servers and channels an agent may use. The MCP extension can enforce this only if you name every Discord object in `references`. It refuses the call before your code runs if access is missing, and checks again before the agent gets the answer. It can't check objects your code looks up on its own.

`kind` is `user`, `guild`, `channel`, `message`, `attachment`, `member`, `role`, `event`, `stage`, `sound`, `emoji`, `sticker` or `application`. If an argument decides the kind, name that argument in `kindFrom` instead. `access` is `read` by default, `write` for what a member does and `manage` for what a moderator does.
