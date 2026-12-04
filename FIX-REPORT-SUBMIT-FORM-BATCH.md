# Submit-Form Fix Batch — Report

**Date:** 2026-12-04 (IST)
**Repo:** `virat12912-pixel/apex-clip-scale`, branch `main`
**Source dir:** `~/workspace/apex-site-fix`
**Live site:** https://amplifyclipping.lovable.app
**Live Supabase:** `ycvgjzbfsatzymqxbdpr` (Tokyo)

## Scope (all Ramon-approved, sent 2026-12-04 ~11:21–11:26 IST)

Five fixes, all in the clip-submit / final-submission flows:

1. **Remove the confirmation step from clip submission** — the agree-to-terms
   checkbox that gated Submit.
2. **Mobile-friendly submit form** — 390px, no sideways scroll, phone-sized
   tap targets, no input zoom.
3. **Final Submission video upload rejects videos** — a screen RECORDING box
   showed "Upload failed — Only image files can be uploaded."
4. **Demographics must be a screen recording, not a photo.**
5. **Remove the whole Attestations card** from the Final Submission form.
6. **Batch-failure prefix** — a rejected clip's box read as if the whole
   batch failed ("Clip 4 of 4 failed after 3 clip(s) were already
   submitted...").

## Files changed

| File | Change |
|---|---|
| `src/pages/CampaignDetail.tsx` | (1) agreement checkbox + guard + state + import removed; (2) tap targets 44–48px |
| `src/components/campaigns/FinalSubmissionForm.tsx` | (3) upload passes `kind` through; (4) Demographics → RecordingUploader; (5) Attestations card deleted, validations + payload fields + state removed, dead ImageUploader deleted |
| `src/hooks/useFinalSubmissions.ts` | (3) `uploadFinalSubmissionScreenshot` validates by `kind` (video for recordings, image for screenshots); (5) create-mutation attestation fields now optional |
| `src/lib/uploadValidation.ts` | (3) new `validateVideoUpload` (mp4/mov/webm/m4v/mkv, 100 MB cap) |
| `src/hooks/useSubmissions.ts` | (6) `failPrefix` now insert-error only |
| `tests/uploadValidation.test.ts` | 4 new video-validator tests |
| `tests/submitNoSave.test.ts` | min-h-12 update + 5 new regression tests |

## 1. Confirmation removed (CampaignDetail)

Deleted: the `Checkbox` import, `agreeToTerms` state, the
`if (!agreeToTerms)` guard ("Agreement required" toast), the Agreement UI
block ("I confirm that my clips meet all campaign requirements..."), the
`!agreeToTerms` term in the submit button's `disabled`, and the
`setAgreeToTerms(false)` reset. Submit now goes straight through.
URL validation, ownership check, platform checks untouched.

## 2. Mobile-friendly submit form (CampaignDetail, 390px)

- Base `Input` is already `text-base` (16px) on mobile (`md:text-sm`), so
  tapping a URL field does not zoom the phone — no change needed there.
- Platform pills: `min-h-11` (44px tap target, was ~36px).
- "Add Another" and "Verify Account" buttons: `min-h-11`.
- Remove-clip X button: `h-11 w-11` (44px, was 40px).
- Submit button: `min-h-12` (48px, was 40px).
- Already fixed in earlier work and left as is: platform pills wrap
  (`flex flex-wrap`), URL input shrinks (`min-w-0 flex-1`), tab triggers
  shrink + truncate, submit button wraps (`whitespace-normal`).

## 3. Video upload fix (root cause)

`uploadFinalSubmissionScreenshot` ran EVERY file through
`validateImageUpload`, which rejects anything not `image/*` with "Only
image files can be uploaded." — including the screen recordings the form
is for. The form's own kind check and the input's `accept="video/*"`
were already correct; the shared upload helper was the bug.
Fix: new `validateVideoUpload` (video/* MIME + mp4/mov/webm/m4v/mkv
extensions, 100 MB cap, lenient about a missing extension because mobile
photo pickers sometimes hand back extension-less videos) and a `kind`
param on the helper (`"recording" | "screenshot"`, default `"screenshot"`).
**No server-side fix needed:** the `final-submissions` bucket has no MIME
restriction — verified live via Management API SQL, the INSERT policy is
owner-folder only (`bucket_id = 'final-submissions' AND
auth.uid() = foldername(name)[1]`).

## 4. Demographics is a recording now

Demographics section: `ImageUploader` → `RecordingUploader`, kind
`"screenshot"` → `"recording"`, label "Demographics screen recording
(required)", helper "Screen recording of your audience demographics —
admins verify payouts against it.", validation message "Demographics
screen recording required / Upload the demographics screen recording".
Still stored in the same `demographics_screenshot` DB field (holds a file
URL; no migration). The now-unused `ImageUploader` component deleted.
All 5 upload boxes in the form are now recordings.

## 5. Attestations card removed

Deleted the whole card (Follower count input, "I ran paid ads",
"I deleted any of these videos", "This content is original" checkboxes).
Removed: the "Followers count required" and "Originality attestation
required" validations from `handleSubmit`; `followers_count`,
`ran_paid_ads`, `videos_deleted`, `content_is_original` from both the
create and resubmit payloads (the create-mutation type now marks them
optional); the four state variables. DB columns stay with their defaults
(`followers_count` 0, `ran_paid_ads` false, `videos_deleted` false,
`content_is_original` true), so omitting them from the insert is safe —
no migration. The edge-function follower checks for verified accounts
were NOT touched (separate house rule).

## 6. Batch-failure prefix (useSubmissions)

`failPrefix` ("Clip X of Y failed after Z clip(s) were already submitted.")
was prepended to EVERY per-clip failure once any clip was inserted, so a
single rejected clip (e.g. 468 views under the 1,000 minimum) read as if
all 4 failed. Now it is used ONLY on the insert-error path ("Could not
save... do not resubmit the clips that already went through") — the one
case where the batch genuinely could not save this clip after earlier
ones were saved. All 13 other sites (ownership, min views, caption,
bio link, fetch/verify, process failures) show only their own reason.
The summary toast (`formatSubmitSummary`: "3 clips submitted, 1 needs
attention") was already correct and is unchanged.

## Checks

- `npx tsc -b`: **0 TS2304**; 6 pre-existing TS2345 (untouched).
- `npx vitest run`: **146/146 pass** (135 before + 11 new: 4 video-validator
  tests, 5 submit/final-form regression tests, plus the min-h-12 update;
  one test failed mid-batch because it asserted the old `min-h-10`
  submit-button class — updated to `min-h-12`, same intent).
- `npm run build`: clean. Bundle `dist/assets/index-BLGDiH6U.js`,
  md5 `ffc7f1f490253a885827b26919f980b7`.
- Built bundle contains "Demographics screen recording" and "Only video
  files can be uploaded"; contains zero "I confirm that my clips",
  zero "Agreement required", zero "Followers count required", zero
  "Originality attestation required", zero "Demographics screenshot required".

## Deploy

- GitHub commit SHA(s): _to fill after push_
- Lovable deployment ID: _to fill after deploy_
- Live bundle: _to fill after live verification_

## Still owed to a live browser pass (parent's job)

- Submit a clip with no confirmation step; submit form usable one-handed
  at 390px.
- Upload a real video (Google Photos pick) to the Video 1 recording box:
  no "Only image files" error, upload completes.
- Demographics box accepts a video.
- Final report submits with no follower count / attestation checkboxes.
- Mixed batch (3 good + 1 under-minimum): failed clip's box shows only
  its own reason, no "Clip X of Y failed after..." prefix; good clips
  green Submitted.
