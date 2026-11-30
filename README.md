# VideoDefault Downloader

A basic Expo Android app that downloads **direct, authorized video file URLs** into the app's private document storage. Users can play saved videos and optionally export them to the phone's media library.

## Important limitations
- This app does not extract videos from YouTube pages.
- TeraBox and Diskwala pages are not automatically converted into direct download URLs. Use an official/authorized direct file link where the service provides one.
- A URL that opens an HTML webpage, login page, or protected stream is not a direct video file and may fail.
- This starter project intentionally does not bypass authentication, DRM, paywalls, or site restrictions.

## Run
```bash
npm install
npx expo install --fix
npx expo start
```

## Build an APK
```bash
npm install -g eas-cli
eas login
eas build:configure
eas build -p android --profile preview
```

The APK build runs on Expo's EAS service. Free-tier availability and build quotas may change.
