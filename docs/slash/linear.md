# `/linear` — look up an issue or import it into Kanban

Supply a read-only Linear personal API key through `LINEAR_API_KEY` in the environment before starting WrongStack. Keep the key out of chat and project files.

Run `/linear ENG-42` with your issue identifier. The command displays the identifier, workflow status and title, for example `ENG-42 [Open] Fix parser`. Use `/help linear` for syntax.

Each lookup sends one authenticated GraphQL query to `https://api.linear.app/graphql` with the identifier, not repository files or chat history. It times out after ten seconds. Plain lookup displays issue details without creating a card. Neither lookup nor import starts a model turn or updates Linear.

## Import one issue

1. Use `/kanban` to find an open project board.
2. Run `/linear import ENG-42 <board-id>` and review the destination, source link, title, status and description (limited to 4,000 characters). Treat issue content as external data.
3. Run `/linear confirm <code>` with the displayed one-time code within five minutes in the same session and project, or `/linear cancel` to discard it. A new preview or cancellation affects only the current session, even while another session is fetching an issue.

Confirmation saves the previewed snapshot as a pending, unassigned card without fetching Linear again. The card records Linear’s immutable issue ID in its origin. Repeating an import to the same board does not create another card or overwrite local edits.
