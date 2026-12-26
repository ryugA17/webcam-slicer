# Pulp

A 60-second fruit slicing game you play with your hands through a webcam.
TensorFlow.js runs the MoveNet pose model in the browser. Video never leaves the tab.

    npm install
    npm run dev

Open the printed localhost address and click **Start camera**. Sit or stand far enough back that both hands fit in the picture.

## Rules

- Swipe through fruit to slice it. A hand at rest cuts nothing.
- Every 5 fruit in a row raises the multiplier, up to x5. Dropping one resets it.
- A bomb resets the multiplier and costs 5 seconds.

## Code

| File | Job |
| --- | --- |
| `src/tracker.ts` | Opens the camera and turns video frames into poses. |
| `src/pose.worker.ts` | Runs MoveNet with TensorFlow.js on a background thread. |
| `src/hands.ts` | Turns poses into smoothed hands and strokes. |
| `src/game.ts` | The rules. `step` takes strokes and returns the next state and events. |
| `src/render.ts`, `src/audio.ts` | Draw the state and react to events. |
| `src/main.ts` | Connects the parts and runs the screens. |

Difficulty settings are the constants at the top of `src/game.ts`.
`npm test` checks the rules and hand logic. `npm run build` writes a static site to `dist`. Host it over https, because browsers block the camera on plain http.

The model in `public/models/movenet` is Google's MoveNet SinglePose Lightning v4.
