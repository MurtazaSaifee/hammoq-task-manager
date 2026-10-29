# Task Manager

A personal Kanban board. No sign-up: each browser gets an anonymous owner cookie, and your tasks stay with that browser (ADR-0002).

Workspaces: `shared` (task contract and rules), `server` (Express API), `client` (React + Vite), `infra` (placeholder for the AWS CDK stack).

## Run locally

Requirements: Node.js and npm. Tested with Node 26.

```sh
npm install
npm run dev
```

Then open http://localhost:5173. `npm run dev` starts the API on port 3001 and Vite on port 5173, and Vite forwards `/api` to the API.

- With no `MONGO_URI` set, the API starts an in-memory MongoDB replica set. Data is lost when you stop it. The first run downloads a MongoDB binary (mongodb-memory-server), so it needs internet access once.
- To use your own MongoDB, set `MONGO_URI` to a replica-set connection string (transactions need a replica set).

Other commands, from the repo root:

```sh
npm test          # every workspace (Vitest)
npm run typecheck # TypeScript, strict, every workspace
npm run build     # client bundle (client/dist) and server bundle (server/dist)
```
