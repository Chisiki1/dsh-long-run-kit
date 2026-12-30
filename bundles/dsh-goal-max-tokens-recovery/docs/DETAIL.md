# Goal max-tokens recovery

## Behavior

- Listens for `turn/end` with reason `max-tokens`.
- Requires an active goal with remaining goal rounds.
- Sends one short recovery follow-up and calls the public goal resume operation to re-arm the goal.
- Allows at most one recovery per goal. Repeats are left stopped.

## Cost

The bundle registers no tools and no skills. Normal turns receive no added prompt text. The one recovery message is sent only after a qualifying failure.

## Limits

- The recovery is deliberately bounded to one attempt per goal.
- A second max-tokens response for the same goal is left disarmed.
- This bundle does not change context compaction settings.
