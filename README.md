# IQ4U Chess Classroom

React and Firebase chess classroom application with local and online play,
student training, Admin review, lesson content, and Tactics Trainer.

## Local development

- Use Node.js 22.
- Install browser application dependencies with `npm ci`.
- Install Functions dependencies with `npm ci` from `functions/`.
- Build the production client with `npm run build`.
- Run the protected Phase 6 regression suite with
  `npm run test:regressions:phase6`.

Start with [AGENTS.md](AGENTS.md), then read the project knowledge base at
[docs/README.md](docs/README.md) and the shared assistant workflow at
[docs/AI/AI-WORKFLOW.md](docs/AI/AI-WORKFLOW.md).

Regression test inventory and protected feature requirements are documented in
[docs/tests/REGRESSION-REGISTRY.md](docs/tests/REGRESSION-REGISTRY.md).
Firebase production deployment is a separate, explicitly reviewed release
operation and is not part of GitHub synchronization.
