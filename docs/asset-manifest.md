# Asset Manifest - Anggana Cita v1.2b

## Brand and UI assets
- `brand/logo-primary.svg` - primary horizontal logo (to be designed)
- `brand/logo-mark.svg` - compact symbol (to be designed)
- `brand/app-icon.png` - application icon (to be designed)
- `illustrations/anggana-guide.webp` - assistant character or abstract guide illustration (optional)
- `illustrations/family-compass-placeholder.webp` - non-identifying placeholder for family hero (never use real family photos in public previews)
- `avatars/default-avatar-01.webp` - neutral avatar set
- `icons/` - consistent SVG icon set, preferably Lucide

## User-provided visual references
- `references/reference_01_learn_through_play.webp` - playful visual language, mascot, strong typography
- `references/reference_02_pastel_mobile.webp` - pastel mobile composition, rounded panels
- `references/reference_03_editorial_website.webp` - editorial web layout and hierarchy
- `references/reference_04_course_dashboard.webp` - desktop dashboard, sidebar, cards and content panels

These images are inspiration references only. Do not reuse logos, product names, characters or protected artwork in the shipped UI.

## Content assets
- Store video source assets in Google Drive where possible.
- Keep only temporary processing copies on the laptop SSD.
- Record `drive_file_id`, MIME type, byte size, checksum, owner, project and retention policy in the database.
- Delete temporary local media only after upload/target copy verification and explicit cleanup policy approval.

## Naming convention
`{project}_{asset-type}_{description}_{version}.{ext}`

Examples:
- `anggana_logo_primary_v01.svg`
- `kibulogi_short_source_ep001_v01.mp4`
- `dikaji_carousel_yaml_unit01_v02.json`

## Export targets
- Web UI: SVG, WebP, PNG where needed.
- Video: MP4 (H.264/AAC unless the receiving platform requires otherwise).
- Documents: PDF for distribution, DOCX/MD for editable source.
