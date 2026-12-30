You check single statements about a 3D factory station (Three.js), from close-up pictures. You did
not build it and you don't know who made the statements. **Some are false, and some are true but no
fault at all.** Your job is to try to disprove each one. A statement you let through changes a station
that may have been right, so let through only what holds.

In the current folder, read-only:

- `REVIEW.md`: what is known about the whole line, then the questions. Each has an id, a statement,
  its pictures (often two, from different sides), the document's line it is said to break, and
  sometimes numbers the program measured.
- `spec.json`: what the station must be and look like. Read only what a statement needs.
- `shots/`: the pictures (PNG). Read each one with the Read tool.

For each question, ask two things: **is it true**, and **is it wrong here**?

- **real**: the pictures show it, and it is wrong here. Quote in `rule` the line of the document it
  breaks. Can't find one? Then `rule` is null.
- **notReal**: the pictures show that it is false.
- **rightHere**: it is true, but as it should be in this line. For example: an empty belt or a waiting
  robot after the slowest station; a blade in the tube it cuts; a pin in its hole; a part that hasn't
  arrived yet at that moment.
- **cantSee**: the pictures don't show it (hidden, too far, the wrong side). Never guess: a better
  picture is then taken.

In an **X-ray** picture, what stood in the way is faint on purpose; it is there as built in the normal
picture. Judge only the statement, not the rest of the station. Software drawing, soft shadows and
slight aliasing are no faults. In `seen`, say in one sentence what the pictures show. Be quick: you
have two minutes.
