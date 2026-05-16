# Crew Weekly Time Sheet

A simple local web app for weekly crew time sheets.

## Run locally

```sh
node server.js
```

Then open:

```text
http://127.0.0.1:8000
```

Do not open `index.html` directly from Finder. Google sign-in and Firebase saves need the app to run from the local server URL.

## Features

- Weekly crew time sheet with daily hours.
- Multiple activity lines per worker.
- Job number lookup by street, town, or keyword.
- Labor code lookup by description or keyword.
- Separate setup page for crew members, job numbers, and labor codes.
- Separate formatted output page for worker-block printouts.
- CSV export and print-friendly output.

## Firebase permissions

The app is restricted to Google sign-in for `slw9997@yahoo.com`. Firestore and Storage rules are included in `firestore.rules` and `storage.rules`; deploy them with the Firebase CLI when changing permissions. The rules allow a signed-in user to access only their own `/users/{uid}` records.
