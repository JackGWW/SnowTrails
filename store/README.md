# Store listings

The words and pictures on the [App Store](https://apps.apple.com/ca/app/snowtrails/id1553018641) and
[Google Play](https://play.google.com/store/apps/details?id=com.jgwwilliams.SnowTrails).

| | App Store | Google Play |
| --- | --- | --- |
| Words | `store.config.json`, in the root | `google/en-CA/*.txt` |
| Pictures | `apple/screenshot/en-CA/` | `google/en-CA/images/` |

The description is the same in both, so change it in both places.

## Changing the pictures

The captions are in `scripts/build_store_images.mjs`. The screens are in `source/ios` and
`source/android`. After changing either, run:

```bash
node scripts/build_store_images.mjs
```

- The screens are captures of the app on an iPhone 17 Pro Max (1320 × 2868) and on Android at
  1280 × 2856, without a camera cutout. The recordings in them are made up: walks along the trails
  in `data/Trails.gpx`, put through the app's own tracking code. Don't use a real person's route.
- `google/en-CA/images/icon.png` is `assets/icon.png` at 512 × 512. Google Play keeps its own copy, so
  a new app icon has to be uploaded there too. The App Store takes it from the build.
- `source/hill*.webp` is the hill drawn from the LiDAR heights and the trails, like the pictures in
  the app's introduction. Each screenshot shows the next part of it.

## Publishing

**App Store.** Apple only accepts new words and pictures along with a new version, apart from the
promotional text. Once that version exists in App Store Connect, update `releaseNotes` and run:

```bash
eas metadata:push
```

`store.config.json` leaves out the app review contact, the age rating and the categories, so those
stay as they are in App Store Connect.

**Google Play.** Copy the text and pictures into Grow users > Store presence > Main store listing.
They can change at any time, after a short review.
