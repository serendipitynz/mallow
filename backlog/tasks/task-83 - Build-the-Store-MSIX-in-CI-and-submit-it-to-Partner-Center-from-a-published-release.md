---
id: TASK-83
title: >-
  Build the Store MSIX in CI and submit it to Partner Center from a published
  release
status: To Do
assignee: []
created_date: '2026-12-25T10:02:34Z'
updated_date: '2026-12-25T10:19:19Z'
labels:
  - chore
dependencies: []
references:
  - scripts/msix-build.ps1
  - .github/workflows/release.yml
  - src-tauri/windows/msix/AppxManifest.xml
  - backlog/tasks/task-64 - Submit-mallow-to-the-Microsoft-Store.md
documentation:
  - >-
    https://learn.microsoft.com/en-us/windows/apps/publish/msstore-dev-cli/github-actions
  - >-
    https://learn.microsoft.com/en-us/windows/apps/publish/msstore-dev-cli/commands
  - >-
    https://learn.microsoft.com/en-us/windows/uwp/monetize/manage-app-submissions
  - >-
    https://learn.microsoft.com/en-us/windows/apps/publish/publish-your-app/app-package-requirements
priority: medium
ordinal: 104000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Each Store release is made by hand today: check out the tag on a Windows machine, run `scripts/msix-build.ps1`, upload the package in Partner Center, and submit it for certification. This task moves that work to GitHub Actions as far as Microsoft's tools allow. It comes from an investigation on 2026-12-25, made while the v1.3.0 package was being built by hand. The findings below are read from Microsoft's documentation; none of them has been tried on mallow yet.

**What can be automated**

| Step | Automated? | How |
|---|---|---|
| Build the MSIX | yes | a `windows-latest` runner runs `scripts/msix-build.ps1` on the release tag |
| Sign it | not needed | the Store re-signs an accepted MSIX with a Microsoft certificate, so an unsigned package can be uploaded |
| Upload and submit | yes | `msstore publish` (Microsoft Store Developer CLI) |
| "What's new in this version" | yes | `releaseNotes` of each listing in the submission |
| Release after certification | a choice | the submission's `targetPublishMode`: `Immediate`, `Manual` or `SpecificDate` |
| WACK before submitting | unknown | whether `appcert.exe` runs on a hosted runner has to be tried |

- Microsoft's GitHub Actions guide supports updates of free products only, and the app must already be live in the Store. mallow meets both.
- The guide's action is `microsoft/microsoft-store-apppublisher` (`v1.1` in its examples), which installs the CLI. `microsoft/setup-msstore-cli` now resolves to the same repository. The latest CLI release on 2026-12-25 was v0.4.5.

**Proposed shape, in two steps that can land separately**

1. **Build only.** A workflow builds the MSIX from the release tag and keeps it as an artifact. It needs no credentials. The upload stays manual, but no Windows machine is needed for the build.
2. **Submit.** The workflow also submits the package for certification. The proposed trigger is `release: published`, so the Store never gets a version whose GitHub draft was not published. The proposed publish mode is `Manual`, so the last step stays with the owner, as it was for v1.0.0.

**One-time setup, by the owner** (step 2 only)

1. Associate a Microsoft Entra tenant with the Partner Center account. Partner Center can create one.
2. Register an application in Entra, add it to Partner Center's Microsoft Entra applications, and give it the Manager role.
3. Store the tenant ID, client ID, client secret and seller ID as GitHub secrets. The guide's names are `AZURE_AD_TENANT_ID`, `AZURE_AD_APPLICATION_CLIENT_ID`, `AZURE_AD_APPLICATION_SECRET` and `SELLER_ID`.

**Constraints**

- **The secret can act on the Store account with the Manager role.** Keep it in a GitHub Environment that requires approval, not in plain repository secrets.
- **The client secret expires.** Record its expiry date and how to renew it, or a release will be the first thing to find out.
- **A submission made through the API must be changed only through the API.** After an edit in Partner Center, the API can no longer change or commit it, and it may have to be deleted and made again.
- **`msstore publish` deletes a pending draft** and starts again from the last published submission. It therefore has to run before any metadata edit.
- `msix-build.ps1` finds `makeappx.exe` on `PATH` or under the Windows SDK folder. Whether the runner image satisfies that is to be checked.

**To find out on the first run**, with `msstore publish --noCommit`, which leaves the submission as a draft:

- whether the `runFullTrust` justification carries over from the last submission. The submission resource in the API documentation lists a package's capabilities but has no field for the justification.
- whether `targetPublishMode` carries over, or has to be set each time.
- whether a submission made through the API and held by `Manual` can be released with the button in Partner Center.
- whether an individual developer account can associate a tenant. The pages that were read name no restriction, and do not say it is allowed either.

**Out of scope**: the listing's screenshots and trailers, package flights and gradual rollout, and the store listing's text apart from the release notes.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 A workflow builds the Store MSIX from a release tag with scripts/msix-build.ps1 and keeps it as an artifact, with no credentials
- [ ] #2 A package built by that workflow is accepted by Partner Center
- [ ] #3 Whether WACK runs on the hosted runner is recorded, and it runs there if it can
- [ ] #4 Publishing a GitHub release submits that version's package for certification, with release notes in Japanese and English
- [ ] #5 A certified submission is not released to the Store until the owner releases it
- [ ] #6 The Store credentials are held in a GitHub Environment that requires approval, and the client secret's expiry and renewal are documented
- [ ] #7 The four open questions for the first run are answered from a draft submission and recorded
- [ ] #8 AGENTS.md and AGENTS.ja.md describe the Store release steps, including the ones left to the owner
<!-- AC:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
## v1.3.0 の手動申請で分かったこと (2026-12-25)

v1.3.0 のパッケージを Partner Center に手動でアップロードし、審査に申請した。申請時の値はオーナーの報告による。

- `runFullTrust` の理由: TASK-64 に記録した v1.0.0 の文章 (458 文字) と完全に一致した。
- 公開方法: 手動。v1.0.0 の申請と同じ。

どちらも、Partner Center の画面で更新を申請したときの値である。API で作った提出にも引き継がれるかは、まだ確かめていない。初回の `--noCommit` の下書きで、この 2 つの値と比べる。

「このバージョンの最新情報」は日英の文章を手で書いた。GitHub のリリースノートは PR の一覧なので、そのままでは使えない。macOS だけの修正 (TASK-82) は、Store 版には関係がないため省いた。自動化するときも、Windows の利用者向けの文章を別に用意する必要がある。
<!-- SECTION:NOTES:END -->
