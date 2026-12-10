# Known gaps

Things we know are not done, and why.

- **No operator login.** The starter kit has none and the requirements put it out of scope. The incident (people, pins, areas, messages, locations, record) is protected; drone telemetry, video and the control panel are open to anyone who can reach the server.
- **Camera footprint (6.1).** The map shows the drone's heading, not the area the camera sees. The simulator gives no camera angle or field of view.
- **Ownership handover (6.7, shift change).** The owner key stays in the tab that started the incident. Building a safe handover needs its own flow.
- **Step-through replay (6.8).** The record is ordered and timed, but there is no slider that rebuilds the screen at a moment.
- **Nothing is stored.** A server restart loses every incident (in-memory store, as agreed).
