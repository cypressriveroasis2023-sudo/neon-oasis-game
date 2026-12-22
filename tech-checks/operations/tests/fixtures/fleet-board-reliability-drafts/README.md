# Historical migration inputs (tests only)

These files are exact copies of `tech-checks/operations/db/fleet-board-reliability-20261109.sql` in the specified historical commits, fetched via the GitHub repository API. They are not production migrations and must never be run outside the isolated migration regression test.

| Commit | Git blob SHA |
| --- | --- |
| `cb980cab46c8bbe1fc8ac5e149465ac70fa6c4dd` | `59c9f77ac13914e25c98d7b11e649b8ef9d589e7` |
| `bb322a5131e623ef6e680eefde7134ae37c9320d` | `ab22a78be12fb0304013651439d0257d5421f8c5` |
| `6454b6136b20239b881f9ddf359a41e0ceff3435` | `e56a68e79eafc8b743d845bb9e15008bd703dbe8` |

The regression verifies each fixture's blob hash, then applies it to a separate in-memory database before testing the current migration twice. Keeping the exact bytes in the test tree allows the same regression to run in shallow CI checkouts without fetching abandoned draft commits. Do not edit or normalize the fixtures.
