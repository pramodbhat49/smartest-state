INSERT INTO meta (k, v) VALUES ('cat_counts', '{"geography":7990,"gk":7365,"india":9831,"science":6289,"sports":8601,"maths":5891}') ON CONFLICT(k) DO UPDATE SET v = excluded.v;
