<p align="center">
  <img src="apps/web/public/takeflow-icon.svg" alt="TakeFlow" width="88" height="88" />
</p>

<h1 align="center">TakeFlow</h1>

<p align="center">
  An open-source infinite canvas for AI creation. Write scripts, plan shots and generate images and videos with your own models.
</p>

<p align="center">
  <a href="https://www.takeflow.ai">Website</a>
  ·
  <a href="README.md">中文</a>
  ·
  <a href="LICENSE">MIT</a>
</p>

<p align="center">
  <img alt="License: MIT" src="https://img.shields.io/badge/license-MIT-blue.svg" />
  <img alt="Node.js 22.22+" src="https://img.shields.io/badge/node-%3E%3D22.22-brightgreen.svg" />
  <img alt="pnpm 10" src="https://img.shields.io/badge/pnpm-10-orange.svg" />
</p>

TakeFlow runs on your machine. Conversations, canvases, assets, and channel settings stay in the browser IndexedDB. There is no database and no bundled model. Generation requests are forwarded by the local server to the providers you configure.

**v0.1.0-alpha.1 · Desktop preview**. Try the editable coffee storyboard, brand concepts or travel narration without credentials. Creating a sample writes a local copy and makes no generation requests. Generation requires a configured model and may incur provider fees.

![TakeFlow walkthrough](docs/screenshots/tour.gif)

[Workspace screenshot](docs/screenshots/home.png) · [Canvas screenshot](docs/screenshots/canvas.png)

![Editable three-shot storyboard](docs/screenshots/canvas.png)

[Release notes](CHANGELOG.md) · [Canvas guide in Chinese](docs/canvas.md) · [Licensing](NOTICE.md)

Open the [developer center](https://www.takeflow.ai/developers) for framework-specific instructions. For downloads matching your installed version, start Studio and open the [local offline kit](http://127.0.0.1:8300/integration).

## [Integrate with an AI coding assistant](docs/integration/AI-INTEGRATION.md)

Studio is the standalone workstation. The SDK and trusted node extensions are available as an unpublished local preview.

[React](docs/integration/react.md) · [Next.js](docs/integration/nextjs.md) · [Web Component](docs/integration/web-component.md) · [iframe](docs/integration/iframe.md) · [Prism](examples/custom-platform)

## Features

- **Agent chat**: calls image and video generation when needed, with skills and remote MCP
- **Image and video generation**: text-to-media and reference images; video nodes accept reference images
- **Text to speech**: generates audio through the selected channel protocol
- **Node canvas**: text, image, video, audio, panorama, prompt reverse, and workflow clips
- **Local assets**: generation results, uploads, subject library, and prompt library
- **Bring your own providers**: custom OpenAI-compatible APIs, plus Token75, Manju Cat, Volcengine Ark, Alibaba Cloud Model Studio, Kling, Google Gemini, and Ollama

Local ComfyUI workflows support image and video generation. Video and audio reference support depends on the channel, model and mode. Check the video specifications in Settings. Voice cloning, digital humans, accounts and cloud sync are unavailable.

## Getting started

With the prerequisites below, double-click `Start-TakeFlow.bat` on Windows or run `sh Start-TakeFlow.command` on macOS. The launcher checks your tools, installs locked dependencies and opens the local app. Alternatively, run `docker compose up --build` in the repository root. Stop it with `docker compose down`. Use one method at a time.

Requires [Node.js](https://nodejs.org/) 22.22+ and [pnpm](https://pnpm.io/) 10.

```bash
pnpm install --frozen-lockfile
pnpm dev
```

Open [http://127.0.0.1:8300](http://127.0.0.1:8300).

1. Go to **Settings → Channels**
2. Enter the base URL and API key, then enable the channel
3. Fetch or manually add models, confirm capability and protocol, and enable the ones you need

The model list starts empty. For Ollama and ComfyUI, test the connection without a key, then enable the channel and the models or workflows you need.

Local chat can use [Ollama](https://ollama.com/). The default address is `http://127.0.0.1:11434`.

For production:

```bash
pnpm build
pnpm --filter web start
```

TakeFlow needs a long-running Node process. Generation jobs keep polling after the request returns, so short-lived serverless functions are a poor fit.

## Data and keys

Use **Settings → 画布备份** to export a .takeflow archive before upgrading. It includes all canvas projects, folders, media, subjects and workflow snippets. It excludes chat, provider settings and running jobs. Keep it private. Import into a fresh profile. Duplicate records cancel the import. Remote URLs can expire.

The server binds to 127.0.0.1. IndexedDB is scoped to the browser profile, hostname and port. If you used localhost before, keep that URL or export there first. Avoid switching addresses while editing. Do not expose this single-user service publicly.

- Conversations, canvases, task records, and channel settings stay in the current browser
- You enter API keys yourself. Requests go through local Route Handlers and are not stored in this repository
- Job receipts and results live in `~/.takeflow/jobs` (override with `TAKEFLOW_JOB_DIR`). Docker Compose uses a named volume. Records expire after 24 hours and new submissions trigger periodic cleanup. Reopen the original canvas to resume polling with the original channel. If the receipt is missing, check the provider history. TakeFlow does not automatically resubmit the job.
- Clearing browser data removes local records

Do not commit `.env` files, API keys, or exported local data.

## Scripts

```bash
pnpm typecheck
pnpm test
pnpm lint
pnpm build
```

## Layout

```text
apps/web                   Next.js app
docs/adding-a-provider.md  Add an image or video protocol
TECH_STACK.md              Stack notes
```

Canvas requests are handled in the browser. Generation requests are forwarded by Route Handlers to the providers you configure.

## Docs

- [Provider guide (Chinese)](docs/providers.md) · [FAQ (Chinese)](docs/faq.md)
- [Architecture (Chinese)](docs/architecture.md) · [Roadmap (Chinese)](ROADMAP.md)
- [Direct dependency licenses](docs/third-party.md)
- [Tech stack](TECH_STACK.md)
- [Add a provider protocol](docs/adding-a-provider.md)
- [Contributing](CONTRIBUTING.md)
- [Security](SECURITY.md)

## Contributing

Issues and pull requests are welcome. Please read [CONTRIBUTING.md](CONTRIBUTING.md) first.

## License

[MIT](LICENSE)
