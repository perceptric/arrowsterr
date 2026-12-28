# Arrowsterr in the ChatGPT app directory

Arrowsterr's MCP server (`https://app.arrowsterr.com/api/mcp`) already works in ChatGPT with OAuth and dynamic client registration. This folder holds what OpenAI's directory review asks for. Check each field against the form when you submit, since OpenAI changes it from time to time.

The package follows OpenAI's [submission guide](https://developers.openai.com/apps-sdk/deploy/submission): the listing, test cases and release notes are in `plugin.json`, and the server and its sign-in are in `mcp.json`.

## Before you submit

1. **Verify your identity or business** in the [OpenAI organization settings](https://platform.openai.com/settings/organization/general). The directory shows that name as the developer. Organization owners can submit, and so can members with Apps Management Write.
2. **Make a reviewer account.** Create an Arrowsterr account with sample data (a brand with a few weeks of results, a tracked prompt about project tools for agencies, and some Content Plan pieces), on Starter or higher. Turn off two-step sign-in for it. Reviewers can't use codes or magic links.
3. **Record a demo video.** Show connecting Arrowsterr in ChatGPT, approving it, and running the 5 positive test prompts in `plugin.json`. Upload it somewhere the reviewer can open, like an unlisted YouTube link.

## Submit

1. Zip the files in this folder without this README: `zip -X arrowsterr-chatgpt.zip plugin.json mcp.json logo.png composer-icon.png`.
2. Go to [platform.openai.com/plugins](https://platform.openai.com/plugins), choose **Upload new or existing plugin** and upload the ZIP. This makes a draft that only you can see.
3. Connect the MCP server. OpenAI shows a domain token: add it to the app's `.env` on the server as `OPENAI_APPS_CHALLENGE=<token>`, recreate the app's container, then verify. Arrowsterr serves it at `https://app.arrowsterr.com/.well-known/openai-apps-challenge`.
4. Sign in with the reviewer account and wait for the tool scan. Fix what it finds, then rescan.
5. Fill **Review details** with the reviewer account and the demo video link.
6. Submit for review. Once it's approved, choose **Publish plugin**, since approval alone doesn't list it.

To change the test cases later, edit `plugin.json` and upload the ZIP again. They can't be edited in the dashboard.

## What the server already does for review

- Every tool has `readOnlyHint`, `destructiveHint` and `openWorldHint` set.
- Tools that change data say so in their descriptions and ask the person first.
- Tools that overwrite, publish or delete are marked destructive: `update_content_plan`, `update_draft`, `publish_draft` and `remove_from_content_plan`, which deletes up to 10 pieces per call.
- AI answer text is marked as outside data in tool results.
- The approval screen knows chatgpt.com, so ChatGPT users see no "unknown app" warning.
