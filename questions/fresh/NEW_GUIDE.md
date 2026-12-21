# Writing newer questions (2018 to 2026)

Read /home/user/sq/questions/WRITING_GUIDE.md first and follow every rule in it (format, 90/24
character limits, one clearly correct answer, plausible wrong options, answer position spread evenly,
no pop culture such as films/TV/music/celebrities, no religion or caste, no politics after 1990,
no state-specific trivia, the answer is never the name of an Indian state or UT).

What the owner wants now: fresh, interesting questions about 2018 to 2026 that people talk about,
for example "Who won the 2022 FIFA World Cup?" or "Who won the Golden Ball at the 2026 World Cup?".

Extra rules for recent facts:
1. Put the year in the question so it never goes stale: "Who won the 2024 T20 World Cup?",
   never "Who is the current champion?" or "the latest".
2. Only fixed events that are finished. No records that can still be broken, no rankings.
3. From your own knowledge, write only facts you are completely sure of. For any event from
   1 January 2025 onwards, you must confirm it with WebSearch (and WebFetch if needed) against a
   reliable source (the official body such as FIFA, ICC, IOC, ISRO, NASA, nobelprize.org, or BBC,
   Reuters, The Hindu, Indian Express, ESPNcricinfo). Add "src":"<url>" to that line. If you cannot
   confirm it, leave the question out.
4. Avoid near-duplicates of questions already in /home/user/sq/questions/bank.jsonl: before saving,
   grep the bank for the key name or event (for example grep -i "2022 world cup") and skip facts
   already asked.
5. Mix difficulty: about 35% easy, 45% medium, 20% hard. Easy is something most Indian adults who
   follow the news would know.

Format, one JSON object per line:
{"cat":"sports","q":"Who won the 2022 FIFA World Cup?","o":["France","Argentina","Croatia","Brazil"],"a":1,"d":1,"topic":"football","year":2022}

Save to the file named in your task with Bash heredocs, then run
node /home/user/sq/scripts/check-questions.mjs <your file> /tmp/<slice>-ok.jsonl /tmp/<slice>-rej.jsonl
and fix or delete anything it rejects (it rejects over-long text, banned words like "current" or
"latest", and answers that are Indian state names). Re-run until nothing is rejected.
Reply with only: how many questions, how many have a src, and 5 sample questions.
