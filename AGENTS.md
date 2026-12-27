# Working in this repository

Read [CLAUDE.md](CLAUDE.md) first. It has the rules that never break, the commands and the map of the code, and it applies to any person or coding agent.

In short:

- Stay inside this repository. Do not read or copy files from outside the checkout.
- Keep changes small and on one subject. Do not refactor what the task does not touch.
- Before calling a change done, run `npm run typecheck`, `npm test` and `npm run build`. All three must pass, without tests that always pass and without `any` or `@ts-ignore` to silence the compiler.
- `main` is the live app: every push to it publishes. Work on a branch.
- The repository is public. No personal data, keys or real finances in commits, tests or docs.
