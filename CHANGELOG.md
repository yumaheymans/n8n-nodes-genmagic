# Changelog

## 0.6.0 (2027-01-01)

- Compare incoming rows across three video models with live prices and observed times per clip. No key required.
- Check credit and choose the first row, the rest or the entire batch. Rendering requires an order ID and an explicit spending limit.
- Reuse the same request reference on transient failures. An optional reference per item lets callers retry unchanged orders across executions for 24 hours.
- Correct the batch limit after a one-time credit purchase.

## 0.5.2 (2026-12-29)

- A search for "Kling" or "shorts" in the nodes panel finds GenMagic. Kling 4.0 and Kling 4.5 Preview joined the model list on December 22, and the finished short came with 0.4.0.

## 0.5.1 (2026-12-29)

- **Duration** opens at 4 seconds, a length the model behind **Auto** makes. It opened at 5, which that model does not.
- When the chosen model does not make the length, size or shape you set, GenMagic now makes the closest one it does, and the output says so in `note`.
- When a run stops because the balance is too low, the link that adds credit stands out in the error.

## 0.5.0 (2026-12-29)

- New **Video > Edit** operation: change a finished video with one sentence, or put another person, product or outfit from your pictures into it. It takes a GenMagic clip or a public link to a video of your own (up to 30 seconds), waits until the new version is ready, or returns its ID for **Video > Get**.
- **For Your Own Customer** (customer ID, maximum cost) also covers it.
- **Video > Make a Finished Short** has a **Resolution** option (480p costs less) and starts at 10 seconds, so a first short fits a new account's free credit.

## 0.4.0 (2026-12-29)

- New **Video > Make a Finished Short** operation: an idea or a finished script in, one narrated video out, with filmed scenes, a narrator, captions and music, as one MP4 with its title and script. Set the length (15 to 90 seconds), shape, language, voice, music and pictures to follow. It waits until the video is ready, or returns its ID for **Video > Get**.
- **For Your Own Customer** (customer ID, maximum cost) also covers it.
- **Video > Get** returns the title and the script of a short with the file.
- The credential note, the README and the low-balance hint say that top-up credit is valid for 12 months.

## 0.2.0 (2026-12-26)

- Added the **Batch** resource (`Create`, `Get`, `Get Many`, `Cancel`) backed by `POST /api/v1/batches`, `GET /api/v1/batches/{id}`, `GET /api/v1/batches`, and `POST /api/v1/batches/{id}/cancel`.
- Submit 1 to 12 videos or images in one node call on pay-as-you-go (up to 100 on any monthly plan), with `Estimate Only` dry-run pricing, `Maximum Total Cost (Cents)` spend guards, optional `Webhook URL`, and optional `Wait for Completion` polling.

## 0.1.21 (2026-12-25)

- New **For Your Own Customer** fields on every operation that makes something. **Customer ID** says which of your customers a result is for, so GenMagic keeps what each one cost you and can hold each to a monthly limit you set. **Maximum Cost (Cents)** has a request refused, uncharged, when its price is above it.

## 0.1.20 (2026-12-16)

- New **Image > Remove Background** operation: pass a binary field or HTTPS image URL and get back a transparent WebP cutout via `recraft/remove-background` with no prompt required.
- Added `remove background`, `HappyWan`, and `HeyGen` to the nodes-panel search aliases and updated package keywords and README.

## 0.1.19 (2026-12-14)

- The credential's test request names the node (`X-GenMagic-Client: n8n-node/<version>`), like every other request the node sends, so a key saved in n8n is told apart from one used in someone's own code.
- `GenMagic.node.json` gives `nodeVersion` 2.0, the node's latest version (it said 1.0).
- Removed the self-hosting affiliate line from the README.

## 0.1.18 (2026-12-03)

- Updated nodes-panel search aliases for the current video catalog: replaced `Kling` (removed from the catalog on November 26, 2026) with `Wan` and added `image to video` beside `text to video`.
- Updated the node description, package metadata and README to list Wan, Veo and Seedance instead of Kling.

## 0.1.17 (2026-11-30)

- The hint after a run that leaves too little credit for the next one like it now follows the offer GenMagic leads with for the account (the `lead` of GET /api/v1/billing/offer): when it is the one-off top-up, the hint says what $5 adds in runs like that one, with no subscription, and links that top-up's checkout; otherwise it names the monthly plan as before. An older GenMagic answer without `lead` reads as the plan.

## 0.1.16 (2026-11-30)

- The GenMagic API credential shows what GenMagic costs above its field: a one-time $0.50 starter credit for a new, verified account (one per person), then pay as you go from the balance with top-ups from $5 and no subscription, prices in each model dropdown and on every result, and a link to the page that gives the key and adds credit. The README's Credentials and Pricing sections say the same.

## 0.1.15 (2026-11-26)

- Generated files are returned as binary data again. Since November 11 GenMagic serves new files from its own media store (axrsv1b9sa2ny4qv.public.blob.vercel-storage.com), which the node did not count among GenMagic's hosts, so every Image, Video and Audio result came back with its URL and the note "files are only downloaded from GenMagic's own hosts" instead of the file. The media store is now one of the hosts files are downloaded from.

## 0.1.14 (2026-11-26)

- When a run leaves the balance too small for the next run like it, the output pane shows a hint: the monthly plan that keeps the workflow running, sized to what that run cost (about how many runs like it a month the plan covers), with a link to a secure checkout for the account (no sign-in for an account that has not paid before) and a one-off top-up beside it. It is read from GenMagic's GET /api/v1/billing/offer, shown at most once per execution, and never changes a run's output or fails it.
- "Your GenMagic balance is too low for this generation" now links the way to pay: the error's description shows GenMagic's own message (what the run costs, what the balance holds, the plan sized to it) with the checkout as a link you can click, where it used to be an address in plain text.

## 0.1.13 (2026-11-17)

- Image > Generate takes several reference images in one generation: Reference Images (Binary Fields) and Reference Image URLs now take comma-separated lists (fields first, then URLs, up to 16), sent in order, so a model such as Nano Banana or Qwen Image can follow a layout and two characters together. Say in the prompt which image is which. One reference works as before.

## 0.1.12 (2026-11-12)

- Video > Generate can end a clip on a picture: new End Image (Binary Field) and End Image URL options, sent with the opening image so the clip goes from one picture to the other (start and end frames). For models whose frame_images include last_frame (listed by Model > Get), such as Veo 3.1, Kling 3.0, Seedance 2.0 and 2.5, Wan 3.0 and Hailuo 3. Not combined with reference images.

## 0.1.11 (2026-11-11)

- Talking-photo models such as HeyGen Avatar IV now appear in Video > Generate's model list: send a portrait as the opening image and the words as the prompt, and the person in the photo says them, lip-synced. The clip lasts as long as the words take to say.
- New Voice option (Video > Generate > Options) for talking-photo models: a voice by name from the model's voices (listed by Model > Get), such as Cassidy or Otto, the same in every clip. Other models ignore it.

## 0.1.10 (2026-11-10)

- Video > Generate waits up to 600 seconds by default (was 300). Measured on GenMagic over 30 days, Wan 3.0 clips take 337 seconds at the median and 390 at the 90th percentile, so with the old default most Wan 3.0 runs returned "still rendering" and a job ID instead of the clip. The field's description now says most clips finish in two to seven minutes.

## 0.1.9 (2026-11-04)

- Search aliases are back to the set n8n approved in 0.1.6 (the media GenMagic makes and its best-known model families), as n8n's review of 0.1.8 asked: the vendor product names and generic phrases added in 0.1.7 and 0.1.8 are gone. The node description and README still name the models GenMagic runs.
- Everything else from 0.1.7 and 0.1.8 stays: the description that names the model families, the README links to the GenMagic templates in n8n's library, and the credential help that goes straight to genmagic.co/get-api-key.

## 0.1.8 (2026-11-03)

- Search aliases for how people phrase what they want in the nodes panel (generate image, generate video, create image, create video, image generator, video generator, AI art, thumbnail, product photo) and for model generations by number (Veo 3, Kling 3, Seedance 2, FLUX 3), plus MiniMax (Hailuo's maker), Krea and HappyHorse.
- The node's description names the model families (Veo, Kling, Seedance, Wan, Nano Banana, FLUX, GPT Image): it shows under the name in the nodes panel, and tools that index n8n nodes for AI assistants (n8n-mcp) search it, where a search for a model name found no GenMagic before.
- README: links the four GenMagic templates in n8n's own template library (one-click import).
- The credential, its help text, the wrong-key error and the README now send people to genmagic.co/get-api-key, which goes straight through sign-up and email verification to the key, instead of the API docs.

## 0.1.7 (2026-11-01)

- Search aliases for the model families GenMagic's catalog runs today and did not name yet (HeyGen, Wan, Grok Imagine, Gemini Image, Qwen Image), and for what n8n users make with the node (image to video, avatar, talking head, voiceover, YouTube Shorts, faceless video, UGC). n8n's nodes panel matches a community node on its display name and aliases only.
- README: links the ready-made, tested workflows at genmagic.co/n8n.

## 0.1.6 (2026-10-28)

- Video: Opening Image (a binary field or a URL) makes the clip open on that image, the image-to-video GenMagic's API takes since October 12.
- Video: Reference Images (binary fields and URLs, up to 9) keep characters, products and props consistent through the clip, on the video models made for it (Model > Get shows `references`). A clip follows references or opens on an image, not both.

## 0.1.5 (2026-10-08)

- Categories back to Marketing & Content and Productivity, with no subcategories. n8n's community package scan accepts only its community node categories, and AI is not one of them, so 0.1.4 failed the scan that n8n runs before it ships a version. The search aliases from 0.1.4 stay, and the codex test now checks the categories against n8n's list.

## 0.1.4 (2026-10-08)

- The codex (categories, docs links and search aliases) is now declared in the node's description. n8n builds the verified-node listing that its nodes panel searches from the description alone, so the aliases kept only in GenMagic.node.json never reached it, and a search for "video" or "text to speech" did not show GenMagic under More from the community. GenMagic.node.json repeats the same values, and a test keeps the two equal.
- Categories: AI (with the subcategories n8n's own multimodal vendor nodes use) and Marketing & Content (replaced in 0.1.5). Aliases name the media the node makes and the model families GenMagic runs today (Veo, Kling, Seedance, Hailuo, Runway, Nano Banana, GPT Image, FLUX, Seedream, Recraft, Lyria); Sora is gone, since GenMagic no longer offers it.
- The node's docs links point to GenMagic's n8n and authentication docs.
- README: installing from the nodes panel as a verified community node.

## 0.1.3 (2026-10-02)

- Node version 2: each operation has its own model parameter (imageModel, videoModel, speechModel, musicModel, textModel). Version 1 shared one `model` parameter, and n8n keeps a parameter's value when only its display conditions change, so switching a node from Image to Audio sent the image model to the speech endpoint. Nodes saved as version 1 keep `model` and run unchanged.
- The model dropdowns read GenMagic's public model catalog when the node has no credential yet. n8n requests a newly added node's options before it attaches the saved credential, so the first list used to fail with "Error fetching options". With a credential the catalog is read with it, as before.

## 0.1.2 (2026-10-02)

- The X-GenMagic-Client header carries the package's own version again (0.1.1 still sent 0.1.0); a test now fails if the two differ.

## 0.1.1 (2026-10-02)

- Node categories set to Marketing & Content and Productivity, from the categories n8n supports for community nodes.

## 0.1.0 (2026-10-02)

- First release of the GenMagic node for n8n.
- Image: Generate (prompt or reference image, size, up to 4 images, logo mode).
- Video: Generate (waits for the render, or returns the job ID) and Get.
- Audio: Generate Speech and Generate Music.
- Text: Generate (plain text, writing, code, SVG or a web page).
- Model: Get Many and Get. Account: Get Balance.
- Live model dropdowns listing GenMagic's catalog with each model's price.
- Generated files returned as binary data, with cost and remaining balance on every result.
