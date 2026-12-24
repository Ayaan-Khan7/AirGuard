# Contributing to AirGuard

Thanks for your interest! Code, data checks, design, docs and bug reports are all welcome, and so are first-time contributors.

## Ways to help

| Idea | Skills |
|---|---|
| Add city names, spellings or local-language names to the search (`frontend/src/lib/cities.ts`) | Beginner, TypeScript |
| Try the app on your phone and report what looks or works wrong | No code |
| Log each day's forecast and compare it with what happened: its accuracy has never been measured | Python |
| Improve the estimate between stations on the map: in a one-hour test on Delhi it was no better than the city average | Python, data science |
| Find open, real-time sensor data for cities with few CPCB stations, such as Bengaluru | Research |
| Translate the app into Hindi and other Indian languages | React, languages |
| Check the health advice and accessibility | Public health, accessibility |

Have another idea? Open an issue first, so we can agree on the approach before you spend time on it.

## Make a change

1. Fork the repo and create a branch.
2. Set it up with the steps in the [README](README.md#run-it-locally-windows-powershell).
   The live cards need free API keys (see `backend/.env.example`); everything else works without them.
3. Run the tests for the parts you changed:
   * Backend: `pip install -r backend/requirements-dev.txt` once, then `python -m pytest -q` in `backend/`
   * Analysis: `python -m pytest analysis/tests -q` from the repo root
   * Frontend: `npm test`, `npm run lint` and `npm run build` in `frontend/`
4. Open a pull request that says what changed and why. Add a screenshot if it changes how the app looks.

`main` is protected, so a pull request can be merged only after its checks pass.

## Ground rules

* **Never commit API keys.** Keep them in `backend/.env`, which Git ignores.
* **Never make up readings.** Estimates must be labelled as estimates, and data sources credited.
* People may act on the safety advice, so back up any change to it with a source, such as CPCB or WHO.
* Be kind and respectful.
