# JijaReads design

The search sits in the open sky of a painted meadow. The reader and cat frame the right edge, with cottages at the left. Keep art on the search screen. When someone chooses a book, its cover becomes the main image.

| Role | CSS token or value |
| --- | --- |
| Page | `--paper` #fffef9 |
| Text and headings | `--ink` #253e32 |
| Action | `--green` #3c634d |
| Secondary text | `--muted` #636960 |
| Separators | `--line` #dfdfd3 |
| Headings and titles | Source Serif 4, variable optical sizing |
| Controls and descriptions | Nunito Sans, 500–750 |

Use the cover, title and author as a single link. Keep the bookmark a separate button. Covers occupy two columns on small phones and up to six on desktop. The browsing rows snap horizontally. Search and saved results flow vertically. The detail view places delivery ahead of the synopsis on phones.

Keep transitions brief and honor reduced motion. Use the scoped `.bl` rules in `kindle.css` to preserve the main site's independent typography and canvas.

On phones, Search, Saved and My Kindle stay in a bottom bar above the safe area. The home shelves show part of the next book to invite a swipe. Typing collapses the meadow and pins the query above a vertical list. The saved list uses the same rows. When returning from a book, restore the query and reading position. Keep the delivery action directly below the cover and title in portrait, or beside the cover in landscape.
