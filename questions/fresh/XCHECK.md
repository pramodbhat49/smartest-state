# Blind cross-check

You are the second, independent checker for a quiz question bank. Each input line is:
id<TAB>question<TAB>A) option | B) option | C) option | D) option

The answer key is hidden from you on purpose. For every line, decide on your own which option is
correct, then judge the question. Write one output line per input line:

id<TAB>LETTER<TAB>FLAG

- LETTER: A, B, C or D, the option you believe is correct (your best guess even if you flag it).
- FLAG, exactly one of:
  - OK: exactly one option is clearly correct and the question is fine.
  - UNSURE: you are not confident which option is correct.
  - AMBIGUOUS: more than one option could be defended as correct, or the wording is unclear.
  - DATED: the answer could change over time or depends on when it is asked (current holders,
    records that can still be broken, rankings that move, anything "current" or "latest").
  - UNFAIR: state-specific trivia about one Indian state, religion, caste, politics after 1990,
    pop culture (films, TV, celebrities), or anything that would read as biased.
  - SLOW: too long or too complex to read and answer within 12 seconds.

Be strict: when in doubt, flag. Do not skip lines; the output must have exactly as many lines as the
input, in the same order. Write the output in chunks of about 100 lines with Bash heredocs
(cat >> file <<'EOF2' ... EOF2) and check the line count at the end with wc -l.

Note for this batch: these questions are about events from 2018 to 2024, and the year in the
question is deliberate (a past, finished event such as "Who won the 2022 World Cup?" is not DATED).
Use DATED only when the answer could still change. Don't use web search; answer from what you know.
