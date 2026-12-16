Activate **Save usage** mode for this task:
1. Keep the main session on **Sonnet** (never escalate to Opus).
2. Delegate all file discovery, log inspection, and database/schema searches to the `Explore` subagent (`model: haiku`) first.
3. Run the 3-agent Sonnet pipeline in order for any code, config, or database task: `builder` -> `tester` -> `strict-reviewer`.
4. Keep context concise and do not re-read large files unnecessarily.

User task: $ARGUMENTS
