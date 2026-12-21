INSERT INTO meta (k, v) VALUES ('cat_counts', '{"geography":3541,"gk":4021,"india":3914,"science":3932,"sports":4757,"maths":3391}') ON CONFLICT(k) DO UPDATE SET v = excluded.v;
