# Prolonged recovery across retention expiry

Guards for theoretical long-delay/retention-expiry combinations are out of scope.
Existing retry safeguards remain.

## Why this is out of scope

Extra complexity isn't justified by an unreproduced, multi-day failure scenario.

## Prior requests

- Add a readiness check inside `ResumeProcessing` for a saved processing decision
  replayed after the existing workflow finishes and expires. Rejected.
