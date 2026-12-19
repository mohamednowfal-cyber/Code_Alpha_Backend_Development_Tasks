WITH demo (
  slug, title, category, summary, description, venue,
  days_ahead, local_start, length_hours, capacity, image_path
) AS (
  VALUES
    (
      'after-dark-live', 'After Dark Live', 'Music',
      'A night of live music, emerging artists, and late-night energy.',
      'Spend an evening with a rotating lineup of independent artists, from stripped-back acoustic sets to a full-band closer. Doors open 30 minutes before the first set. Bring your registration confirmation to check in.',
      'The Foundry', 6, time '19:00', 3, 120, '/images/music.jpg'
    ),
    (
      'build-whats-next', 'Build What’s Next', 'Technology',
      'Meet the makers shaping what’s next in design and technology.',
      'Join local developers, designers, and founders for lightning talks and a panel on building products in the open. Stay after the talks to meet speakers and fellow attendees. All experience levels are welcome.',
      'The Assembly', 8, time '10:00', 4, 80, '/images/tech.jpg'
    ),
    (
      'clay-and-coffee', 'Clay & Coffee', 'Workshops',
      'Get your hands dirty at a relaxed, beginner-friendly pottery session.',
      'Learn the basics of wheel throwing with a studio potter, then make a small piece of your own. Your spot includes clay, tools, firing, and a cup of coffee. Wear clothes you are comfortable getting messy.',
      'Studio Terra', 10, time '11:00', 2, 12, '/images/pottery.jpg'
    ),
    (
      'the-long-table', 'The Long Table', 'Food & Drink',
      'Take a seat at a shared table for a seasonal tasting menu.',
      'A neighborhood kitchen serves a rotating menu of small plates at a communal table. Meet the cooks, hear how each dish came together, and share a meal with new people. Tell the venue about dietary requirements before the event.',
      'The Courtyard Kitchen', 13, time '18:30', 2, 30, '/images/food.jpg'
    ),
    (
      'open-gallery-night', 'Open Gallery Night', 'Arts & Culture',
      'An evening with independent artists and their latest work.',
      'Explore new work by painters, photographers, and printmakers from across the city. Artists will be on hand to talk about their process and answer questions. Drop in any time during the event.',
      'The White Room', 15, time '17:00', 3, 55, '/images/art.jpg'
    ),
    (
      'sunday-in-the-park', 'Sunday in the Park', 'Community',
      'Bring a blanket and spend a slow morning with your neighbors.',
      'Meet at the main lawn for a relaxed picnic and a handful of lawn games. Bring a refillable bottle, your favorite snack, and a blanket. Come with friends or meet someone new when you arrive.',
      'Cubbon Park', 18, time '09:00', 2, 90, '/images/community.jpg'
    )
), scheduled AS (
  SELECT *, (
    event_date + CASE WHEN slug = 'sunday-in-the-park'
      THEN (7 - extract(dow FROM event_date)::integer) % 7 ELSE 0 END + local_start
  ) AT TIME ZONE 'Asia/Kolkata' AS starts_at
  FROM demo
  CROSS JOIN LATERAL (
    SELECT (now() AT TIME ZONE 'Asia/Kolkata')::date + days_ahead AS event_date
  ) AS dates
)
INSERT INTO events (
  slug, title, category, summary, description, venue, city, time_zone,
  starts_at, ends_at, capacity, image_path
)
SELECT slug, title, category, summary, description, venue, 'Bengaluru',
  'Asia/Kolkata', starts_at, starts_at + make_interval(hours => length_hours),
  capacity, image_path
FROM scheduled
ON CONFLICT (slug) DO NOTHING;
