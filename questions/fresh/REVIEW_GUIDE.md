# Review: which old questions to take out

The quiz is a 1-vs-1 duel between players from Indian states, 5 questions, 12 seconds each, played on
phones by ordinary Indian adults and students. The owner played 60 questions and said many are good,
but old, obscure trivia feels outdated. His example: "How many teams played the World Cup in 1930?"
He likes questions such as "Who won the 2022 FIFA World Cup?".

Each input line is: id<TAB>category<TAB>question<TAB>A) .. | B) .. | C) .. | D) ..<TAB>[correct letter]

For every line decide KEEP or DROP and write one output line:
id<TAB>KEEP or DROP<TAB>short reason (a few words)

DROP when the question is about an old event, record, score, venue, runner-up, statistic or minor
person that most well-read Indian adults would not know and would not care about today. Examples to
DROP: teams at an early World Cup, who scored most runs in the 1975 World Cup, which ground hosted the
first Test in England, a 1902 volcano, who discovered a minor cell part in 1955, the year a minor act
or court case happened, a minor 1930s session of a political body.

KEEP landmark facts that are still common knowledge or taught in school: India's 1983 World Cup win,
the first Moon landing, Indian independence and the Constitution's key dates, Gandhi's Salt March,
famous inventions and discoveries (telephone, penicillin, DNA structure), the first Olympics, famous
Nobel winners such as C.V. Raman, big world events (World Wars, fall of the Berlin Wall). For the
India category be lenient with freedom-struggle and Constitution milestones that are in school
syllabi, and strict with obscure dates, minor acts, minor sessions and minor people.

Also DROP anything with a wrong answer key, two possible answers, or wording too slow for 12 seconds.

Write the output to the file named in your task, with Bash heredocs in chunks of about 100 lines
(cat >> file <<'EOF2' ... EOF2). The output must have exactly one line per input line, same order.
Check with wc -l at the end. Then reply with only: how many KEEP, how many DROP, and 5 example DROPs.
