# How to write questions for the state quiz

Players get 12 seconds per question on a phone, against a player from another Indian state.
Every question must be read, understood and answered inside those 12 seconds.

## Format: one JSON object per line (JSONL)

{"cat":"science","q":"Which gas do plants take in for photosynthesis?","o":["Oxygen","Carbon dioxide","Nitrogen","Hydrogen"],"a":1,"d":1,"topic":"plants"}

- cat: one of gk, sports, science, maths, india, geography (use the one you were given)
- q: the question. Aim for 70 characters or fewer; hard limit 90.
- o: exactly 4 options. Aim for 20 characters or fewer each; hard limit 24. All 4 different.
- a: index (0-3) of the one correct option. Spread the correct answer evenly across 0, 1, 2 and 3.
- d: difficulty. 1 easy (most adults know it), 2 medium, 3 hard (a well-read adult can still get it in 10 s).
  Mix: about 30% easy, 50% medium, 20% hard.
- topic: a 1-3 word topic label.

## Quality rules (a question that breaks any rule must not be written)

1. Exactly one option is correct, beyond doubt, in every standard source. If you are not completely
   sure of a fact, drop the question. A wrong answer key is the worst possible error.
2. The 3 wrong options must be clearly wrong but plausible (same type as the answer: 4 cities,
   4 years, 4 scientists). No joke options.
3. Short and plain. No long stems, no "Which of the following statements is correct", no two-part
   questions, no "NOT"/"EXCEPT" questions, no "all of the above" or "none of the above".
4. Timeless facts only. Nothing that can change: no current office-holders, captains, champions,
   records that can still be broken, rankings by population/economy, "latest", "current", "recent",
   "as of". Historic firsts and fixed events with a year are fine ("Who won the 1983 Cricket World Cup?").
5. No pop culture: no films, TV, film stars, music charts, social media, brands' ad campaigns.
6. No religion, caste, or politics after 1990. No disputed borders, river-water disputes, or anything
   one side would call biased. No questions about a political party.
7. Fair to every Indian state: no state-specific trivia (a state's dances, food, festivals, local
   leaders, districts). The correct answer must never be the name of an Indian state or union
   territory. National-level India facts are fine.
8. No facts where reputable sources disagree (contested "first" claims, disputed dates or heights).
   Use the standard textbook value only when it is the clear consensus.
9. Each fact once. Don't ask the same fact twice in different words, and don't make the reverse
   question of one you already wrote.
10. Indian English spelling. Write numbers as digits. Units in the option text where needed.

## Workflow

- Write in batches of 100 lines. Before saving a batch, re-read every line and check the fact, the
  answer index and the lengths. Delete anything doubtful (writing 95 good lines is better than 100
  with one wrong).
- Save each batch with a Bash heredoc: cat > /home/user/sq/questions/raw/<SLICE>-<NN>.jsonl <<'EOF' ... EOF
- After each file, validate it:
  node /home/user/sq/scripts/check-questions.mjs /home/user/sq/questions/raw/<SLICE>-<NN>.jsonl
  and fix anything it rejects.
