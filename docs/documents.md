# Private document archive

The standalone Praxis Documents view stores PDF and DOCX originals (up to 5 MiB each), with filename, category, status and upload date. It uses the existing private Praxis R2 resume binding (`PRAXIS_RADAR_RESUMES`) under the separate `documents/<account-id>/` prefix. A configured private bucket is required; missing binding fails closed. Do not enable public access on that bucket. There is no change to the Share interface or existing personal radar resume key.

The verified Access account selects the prefix, never a client input. Only active owner/member accounts may use the endpoints. Upload and deletion remain subject to the existing origin checks and quotas. Downloads are attachments with no caching. A user chooses whether a document was prepared, sent or archived; upload does not imply a submitted application.

After verified deployment, sign in to the standalone site and upload original document files via Documents. Keep personal documents outside the repository and test fixtures. The list can be searched and paginated. No content extraction or full-text indexing is performed.
