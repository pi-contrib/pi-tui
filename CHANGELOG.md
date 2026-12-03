# Changelog

## [0.2.1](https://github.com/pi-contrib/pi-tui/compare/v0.2.0...v0.2.1) (2026-12-03)


### Bug Fixes

* rename ask to askQuestions and q to question for API parity ([fa30c15](https://github.com/pi-contrib/pi-tui/commit/fa30c15a61dfe18eef248cad840bb9953706af12))

## [0.2.0](https://github.com/pi-contrib/pi-tui/compare/v0.1.0...v0.2.0) (2026-12-03)


### ⚠ BREAKING CHANGES

* Removed askQuestions, QuestionPanel, and legacy Question/QuestionAnswer helpers in favor of defineQuestions, q, ask, AskPanel, and MaskedInput.

### Features

* rewrite around typed defineQuestions, q.*, and ask API ([#3](https://github.com/pi-contrib/pi-tui/issues/3)) ([b86d562](https://github.com/pi-contrib/pi-tui/commit/b86d56241344889def89da8361770239d1e9f8c9))

## 0.1.0 (2026-11-28)


### Features

* add the question panel and askQuestions helper ([c1521a0](https://github.com/pi-contrib/pi-tui/commit/c1521a095ee2a0d03864f4badc8087afb5b76746))
* typed answers, a finish action, cancel confirmation, and question context ([89c5012](https://github.com/pi-contrib/pi-tui/commit/89c5012c3f92e108769d8b8336d9e9896444ec00))


### Bug Fixes

* join multi-select answers with "; " and stop Enter re-adding unticked options ([5090df2](https://github.com/pi-contrib/pi-tui/commit/5090df2ffc71ee4de1580c7219b95afbb5f4bf74))
* make the default skip answer descriptive instead of instructing the agent ([dd14dda](https://github.com/pi-contrib/pi-tui/commit/dd14ddac54537f32666b7dba04ac52a562edbb52))
