# Goal max-tokens recovery

When a turn ends with `max-tokens` while an active goal has remaining rounds, DSH's goal-round driver disarms the goal. This small Host-only bundle re-arms that goal once and sends one concise recovery instruction.

It does not add a tool, a skill, or any normal-turn prompt text. It only reacts to a `max-tokens` ending with an active goal that still has rounds left.

Recovery is capped at one attempt per goal. A second `max-tokens` ending leaves the goal disarmed and logs the limit. A reasoning-only `max-tokens` step no longer triggers a knowledge success gate before recovery.
