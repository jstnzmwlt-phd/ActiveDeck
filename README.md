# ActiveDeck

ActiveDeck is an interactive presentation platform for teaching. It displays a live PowerPoint deck alongside a real-time audience chat, so students can ask questions by text while a lecture is running. It is designed for medical and health professions education, with a slate/navy/deep-orange academic look.

## What it does

- **Live deck + live chat (80/20 layout).** The presentation fills most of the screen; a chat sidebar runs beside it. Chat updates in real time from Firestore, and messages can be flagged as questions so they stand out from general comments.
- **Easy audience join.** Students join a session with a 6-digit PIN or a QR code and participate with Firebase anonymous authentication — no student accounts. QR codes are also used for attendance, with a student attendance view for the presenter.
- **PowerPoint bridge.** A local bridge program (`activedeck_bridge.py`) connects the web app to a live PowerPoint slideshow running on the presenter's own computer (Windows via COM, macOS via AppleScript). The bridge lets the web app advance, go back, or jump to a slide, and syncs slide images, thumbnails, and speaker notes. Start and stop scripts for Windows are included (`start_bridge.bat`, `stop_bridge.bat`).
- **Annotation and notes.** Presenters and students can draw on slides (pen, arrows, lines, rectangles, circles), add text annotations, and write on a handwritten canvas. Session notes and slide annotations can be exported to a Word document (.docx).
- **Deck uploads and extras.** PPTX upload, screen capture, image lightbox, and a rich text editor for notes.
- **Admin portal.** A PIN-protected admin area (`ADMIN_PIN`) for managing sessions, guarded in the app by `AdminGuard`.

## Data model (Firestore)

- `presentations` — `embedUrl` (Microsoft Office Web Viewer URL), `presenterId`, `createdAt`. Anyone authenticated can read; only the owner can update.
- `messages` — `text`, `userId`, `userName`, `timestamp`, `isQuestion`. Anyone authenticated can read and create.
- Session PINs are verified for uniqueness against a `sessionPins` collection before a session starts.

Security rules for Firestore and Storage are in `firestore.rules` and `storage.rules`.

## Tech stack

- React 19 + TypeScript, built with Vite and styled with Tailwind CSS
- Express 5 API server (`api/server.ts`), with helmet and rate limiting
- Firebase / Firestore for real-time data and anonymous auth
- Python 3 + Flask bridge (`activedeck_bridge.py`) for local PowerPoint control, packaged with PyInstaller (`activedeck_bridge.spec`)
- docx for Word export of session notes; qrcode.react for join and attendance codes

## Run locally

**Prerequisites:** Node.js (and Python 3 if you want the PowerPoint bridge)

1. Install dependencies:

   ```bash
   npm install
   ```

2. Copy `.env.example` to `.env` and fill in the values. `GEMINI_API_KEY` is required for AI features; optional settings include Stripe keys, an OpenAI key, a Microsoft Teams webhook for presenter login alerts, and `ADMIN_PIN` for the admin portal. Firebase client configuration lives in `src/firebase-applet-config.js` in this setup.
3. Run the app:

   ```bash
   npm run dev
   ```

Other scripts: `npm run build` (production build), `npm run preview`, `npm run lint` (type-check with `tsc --noEmit`).

To use the PowerPoint bridge, run `start_bridge.bat` on Windows (or launch `activedeck_bridge.py` / the packaged `.pyw` build directly) on the presenting computer while a slideshow is open.

## Deployment

The repo includes a `Dockerfile` and a `vercel.json`, so the web app can be deployed as a container or to Vercel. The PowerPoint bridge always runs locally on the presenter's machine.
