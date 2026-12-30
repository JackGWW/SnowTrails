# Tracking eval bench

Scores the app's real distance and climb code (`src/services/TrackProcessor.ts`) against surveyed ground.
Run it before and after changing anything in `GPSFilter`, `ElevationTracker` or `TrackProcessor`.

```bash
node evals/tracking/build_terrain.mjs                # once: downloads ~43 MB of LiDAR to data/dem
node evals/tracking/run.mjs                          # the scoreboard (--details for each recording)
node evals/tracking/noise.mjs                        # how noisy the phones are
yarn test src/services                               # fast unit tests, no data needed
```

Recordings come from `data/recordings` (`data/download_recordings.py`). They are people's real location
history: keep them out of git. From a worktree, pass `--recordings` and `--terrain` paths.
Without recordings, the simulated sets still run.

## What it is compared against

- **Real recordings** at least 90% on surveyed trails are matched to those trails. True distance is the length
  of that path; true climb is LiDAR height along it (8 m smoothing, dips under 2 m ignored).
- **Simulated hikes** follow trails with exact known totals, plus the drifting error measured by `noise.mjs`,
  stops and signal loss. App 2.2.3 is as wrong on them (+76% climb) as on real ones (+77% and +89%).
- Every second recording is **held out**. Tune on the tuning half only.

## Forgotten recordings

`node evals/tracking/forgotten.mjs` replays the recordings through `src/services/HikeWatch.ts`. It lists the ones
that look forgotten, and counts the people who would have been asked and then went on hiking. In December 2026:
13 and 1 of 190. It also checks that cutting a route short gives the same distance and climb as recording it did.

Recordings don't say when people really finished, and leave out the worst fixes. So it also adds endings to finished
hikes: GPS that wanders indoors (as recorded, and much worse), moving about the lodge, and driving home. All were
noticed, and the time was usually right to within 3 minutes. Someone moving about a large lodge can be 10 to 20
minutes late. Last, it makes sure that long lunches, starting early and GPS jumps rarely look like the end.

Two real recordings show what it can't tell. Someone who skis next to the trails after their hike is given the end of
the skiing, and someone who walks around town for hours is only noticed when they drive.

## Leaving a route

`node evals/tracking/off_route.mjs` replays walks along known trails as if they were followed as a route, and counts the
people who would have been told that they left it (`src/services/OffRouteWatch.ts`). In December 2026: 1 of 211, who
really did walk 250 m away from it. Poor GPS, jumps and being 100 m off for a minute add none. Only resting
for 20 minutes with GPS that drifts by 35 m does, for 3. It also takes every wrong turn on the suggested routes, with
simulated GPS: all were noticed, usually 2 minutes after getting 60 m away. Being late is fine here, and being wrong isn't.

## Limits

- The terrain method and the reference both use this LiDAR, so real-recording climb scores favour it. The
  independent checks are the simulated hikes, where position is wrong but truth is exact, and the "phone
  altitude only" row, which uses no terrain and still agrees with the reference.
- Phone altitude in iPhone recordings up to 2.2.3 is from sea level. All others are from the GPS ellipsoid, about
  36 m lower. Climb is not affected.
- App recordings up to 2.2.3 were already thinned and smoothed by the old filter, so replaying them is not
  quite the same as replaying raw GPS. Newer uploads also carry `st:rawEle` and `st:verticalAccuracy`.
- Walks off the surveyed trails are not scored.

`build_app_terrain.mjs` turns the LiDAR into the ~10 m grid the app bundles (`data/json/park_terrain.json`).
Terrain: NRCan HRDEM. Contains information licensed under the Open Government Licence – Canada.
