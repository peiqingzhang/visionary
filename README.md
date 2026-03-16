# SeeMate (Visionary)

A voice-driven AI accessibility assistant that helps visually impaired users navigate their world, read text, take photos, and interact with social media — all through natural speech.

Built with the Gemini Live API for real-time multimodal streaming, deployed as both an iOS mobile app (Capacitor) and a web app (Cloud Run).

![Architecture](architecture.svg)

## Features

- **Voice-First Interface** — All interactions driven by natural speech. No visual UI required.
- **Real-Time Scene Description** — Camera feed streamed to Gemini at 1fps for live environment narration.
- **Photo Director Mode** — AI guides users to frame the perfect shot with voice instructions.
- **Image Generation** — Create stylized images from voice prompts via Gemini.
- **Bluesky Integration** — Post text and photos, or have your feed read aloud. Users authenticate with their own credentials.
- **iOS Native App** — Capacitor shell with camera and microphone permissions.

## Tech Stack

| Layer | Technology |
|---|---|
| Frontend | React 19, TypeScript, Vite, Tailwind CSS 4 |
| AI | Gemini Live API (WebSocket streaming), Gemini Image Generation |
| Mobile | Capacitor (iOS) |
| Backend | Firebase (Auth, Firestore, Cloud Storage) |
| Social | Bluesky / AT Protocol |
| Infrastructure | Google Cloud Run, Artifact Registry, Secret Manager, Cloud Build |
| IaC | Terraform |

## Prerequisites

- Node.js >= 20
- A [Gemini API key](https://ai.google.dev/gemini-api/docs/billing) from a paid Google Cloud project
- Xcode (for iOS development)
- `gcloud` CLI (for cloud deployment)
- Terraform >= 1.5 (for infrastructure provisioning)

## Local Development

```bash
# Install dependencies
npm install

# Set your Gemini API key
cp .env.example .env
# Edit .env and add your GEMINI_API_KEY

# Start dev server (http://localhost:3000)
npm run dev
```

## iOS Development

```bash
# Build and open Xcode
npm run ios

# Or just sync without opening Xcode
npm run ios:sync
```

In Xcode:
1. Select your team under **Signing & Capabilities**
2. Choose your device or simulator
3. Hit **Run**

> Camera and microphone permissions are pre-configured in `ios/App/App/Info.plist`.

## Cloud Deployment

### 1. Provision Infrastructure

```bash
cd infra
terraform init
terraform apply -var="gemini_api_key=YOUR_KEY"
```

This creates:
- Cloud Run service (auto-scaling 0–3 instances)
- Artifact Registry repository
- Secret Manager secret for the API key
- Required IAM bindings

### 2. Build & Deploy

```bash
# From project root
./infra/deploy.sh
```

Or manually:

```bash
# Build and push container via Cloud Build
gcloud builds submit \
  --config=cloudbuild.yaml \
  --substitutions=_GEMINI_API_KEY="YOUR_KEY" \
  --project=seemate

# Deploy new revision
gcloud run deploy seemate \
  --image us-central1-docker.pkg.dev/seemate/seemate/seemate:latest \
  --region us-central1 \
  --project seemate
```

## Project Structure

```
src/
├── main.tsx                    # React entry point
├── App.tsx                     # Main app component + tool handler
├── firebase.ts                 # Firebase initialization
├── index.css                   # Tailwind + theme tokens
└── lib/
    ├── live-api-config.ts      # Gemini Live config + system prompt
    ├── audio-streamer.ts       # Mic input / audio playback
    └── bluesky.ts              # Bluesky API (post, read, resize)
infra/
├── main.tf                     # Terraform resources
├── variables.tf                # Input variables
├── outputs.tf                  # Output values (service URL)
├── terraform.tfvars            # Default variable values
└── deploy.sh                   # One-command deploy script
ios/                            # Capacitor iOS project
```

## Gemini Tool Calling

The AI assistant can invoke these client-side functions during a conversation:

| Tool | Description |
|---|---|
| `enableCamera` | Turn on camera after asking user permission |
| `disableCamera` | Turn off camera |
| `takePhoto` | Capture a high-res photo from the video feed |
| `generateImage` | Generate an image from a text prompt |
| `postToBluesky` | Post text and/or image to Bluesky |
| `readBlueskyFeed` | Read the user's timeline aloud |
| `endSession` | End the conversation |

## Environment Variables

| Variable | Description | Required |
|---|---|---|
| `GEMINI_API_KEY` | Google Gemini API key | Yes |
| `APP_URL` | Deployed app URL (injected by Cloud Run) | No |
| `DISABLE_HMR` | Set to `true` to disable hot module replacement | No |

## License

MIT
