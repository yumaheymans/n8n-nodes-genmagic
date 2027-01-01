# GenMagic for n8n

**How much would it cost to turn every row of a spreadsheet into a video?** Connect Google Sheets, a CSV import or your product feed to **Batch > Compare Video Costs**. You get three quotes for the entire input, including a separate price for trying the first row. No API key, signup or rendering required. Only the count and video settings go to GenMagic during comparison.

[Download the 24-product workflow](https://raw.githubusercontent.com/yumaheymans/n8n-nodes-genmagic/0.6.0/examples/price-video-rows.json) · [See the n8n output](https://github.com/yumaheymans/n8n-nodes-genmagic/blob/0.6.0/examples/quote-2027-01-01.json) · [Get a key for the first row](https://genmagic.co/get-api-key?utm_source=npm&utm_medium=readme&utm_campaign=video-rows&model=google%2Fveo-3.1-lite)

## What would 24 product clips cost?

This workflow priced 24 vertical six-second clips at 720p, without sound or opening photos, on January 1, 2027. That is 144 seconds of footage. The last column budgets for three more successful takes, without ordering them.

| Model | First clip | Other 23 | All 24 | 24 plus 3 takes |
| --- | ---: | ---: | ---: | ---: |
| Veo 3.1 Lite | $0.27 | $6.21 | $6.48 | $7.29 |
| Seedance 2.0 Mini | $0.369 | $8.487 | $8.856 | $9.963 |
| Wan 3.0 | $0.54 | $12.42 | $12.96 | $14.58 |

These are quotes. Run the workflow to refresh them. When enough clips have finished on a model, its quote also includes the median time per clip and the time within which 90% finished. Those times cover the model's recent clips across settings. They do not predict when a batch will finish.

1. Install version 0.6.0 or later. Import the JSON in n8n and execute it. Replace the sample input with your rows, using a prompt column, an optional unique ID such as a SKU and an optional public HTTPS opening photo per row.
2. Keep the same input and order. To try the first clip, connect your GenMagic API credential, select **Batch > Make Videos From Rows** and choose a model. Leave **First Row Only** selected and **Start Rendering** off. This checks your balance and key limit for free. With sufficient credit, it also sends the selected prompts, IDs and photo links for a final batch quote.
3. If you have no credit, a $5 one-time top-up covers the example first clip. A $10 top-up covers all 24 on Veo. You spend only the cost of successful clips and keep the unused credit. Batches can contain up to 12 items before purchase or up to 100 after one top-up or with a plan.
4. To order, turn on **Start Rendering**, enter your maximum in whole cents and give this order a unique ID. For the Veo example, 27 cents covers row one. Read its returned `id` with **Batch > Get** and review the clip. Turn rendering off before choosing **Remaining Rows (Skip First)** to check the other 23, then set a separate limit for them. The example uses 621 cents. Keep the same order ID and unchanged inputs when retrying the same request within 24 hours.

GenMagic gives you one API key and one pay-as-you-go balance for 450+ AI models from every major lab: images (GPT Image, Nano Banana, FLUX, Seedream, Recraft background removal and more), video (Veo, Seedance, Kling, HappyWan, Wan, Hailuo, HeyGen, Runway and more), speech, music (Lyria) and text. Pick a model per step, or let GenMagic pick one for you, and get the generated file straight into your workflow.

[n8n](https://n8n.io/) is a [fair-code licensed](https://docs.n8n.io/n8n-community-license/community-license/) workflow automation platform.

[Installation](#installation) ·
[Operations](#operations) ·
[Credentials](#credentials) ·
[Usage](#usage) ·
[Pricing](#pricing) ·
[Compatibility](#compatibility) ·
[Resources](#resources) ·
[Version history](#version-history)

## Installation

GenMagic is a verified community node, so it installs from the nodes panel on n8n Cloud and on self-hosted n8n: open the nodes panel, search for GenMagic (or for what you want to make, such as video or text to speech), select it under More from the community and select Install. See n8n's guide to [installing verified community nodes](https://docs.n8n.io/integrations/community-nodes/installation/verified-install/); an instance owner or admin installs it once for everyone on the instance.

On self-hosted n8n you can also follow the [GUI installation guide](https://docs.n8n.io/integrations/community-nodes/installation-and-management/gui-installation/) and install the package `n8n-nodes-genmagic` from Settings > Community Nodes.

## Operations

| Resource | Operation | What it does |
| --- | --- | --- |
| Image | Generate | Generate an image from a prompt, edit a reference image, or follow several references together, such as a layout and two characters (from binary fields, URLs, or both). Choose the size, up to 4 images per run, or steer the model toward a logo. |
| Image | Remove Background | Remove the background from a product photo or portrait (from a binary field or HTTPS URL) and return a transparent WebP cutout with no prompt required (`recraft/remove-background`). |
| Video | Create Storyboard | Turn an idea or script (plus up to 3 reference images) into 4, 6, or 8 consistent-character scene frames and a ready-to-run `batch` payload for `Batch > Create`. |
| Video | Edit | Change a finished video with one sentence ("make it snow", "she says 'See you tomorrow' instead"), or put another person, product or outfit from your pictures into it. Takes a GenMagic clip or a public link to a video of your own, up to 30 seconds. The rest of the video stays as it is. |
| Video | Generate | Generate a video clip from a prompt with any text-to-video model, open it on an image of yours, or keep characters, products and props consistent with reference images. Set the aspect ratio, length, resolution and sound. The node waits for the render (up to a limit you set) and returns the clip. |
| Video | Get | Get a video job by ID, with the clip once it is ready. Use it after Generate with Wait for Completion turned off, for example after a Wait node. |
| Video | Join Clips | Stitch a completed video batch or list of clip IDs/URLs into one finished MP4 for free, with optional voiceover or music audio track mixing. |
| Video | Make a Finished Short | Turn an idea or a finished script into one narrated video with filmed scenes, a narrator, captions and music. Choose 10 to 90 seconds, the shape, the language, the voice and the music, and add up to 4 pictures that have to be recognised. Returns the MP4 with its title and script, ready to post. |
| Audio | Generate Speech | Turn text into spoken audio, with a choice of voice on models that offer several. |
| Audio | Generate Music | Generate an original music track from a description of its genre, mood, instruments and tempo. |
| Batch | Compare Video Costs | Price 1 to 100 incoming rows on Veo, Seedance and Wan without credentials. |
| Batch | Make Videos From Rows | Check or submit the first item, the remaining rows or the full list with an order ID and a cost limit. |
| Batch | Create | Create or price (`Estimate Only`) a batch of 1 to 12 videos or images before purchase (up to 100 after a top-up or with a plan) in one request, with optional spend guard (`Maximum Total Cost`), webhook callback, and completion polling. |
| Batch | Get | Get a batch by ID with progress counts, total cost, and every finished clip or image URL with its `custom_id`. |
| Batch | Get Many | List recent batches, newest first. |
| Batch | Cancel | Stop remaining queued items in a batch (items already rendering finish normally). |
| Text | Generate | Write text, code, an SVG or a complete web page with any text model, with optional extra instructions. |
| Model | Get Many | List the models GenMagic offers, with their capabilities and prices. Filter by category, capability or name. |
| Model | Get | Get one model's capabilities, prices, supported video lengths and resolutions, and voices. |
| Account | Estimate Cost | Get an upfront per-call and multi-run cost quote for any video, image, audio, or text model ($0 spent), including live balance coverage, affordable calls, and signed funding links. |
| Account | Get Balance | Get the credit balance and total spend of your API key. |

Every generation returns the file as binary data (ready for nodes that upload, post or email files), its hosted URL, the model used, what the generation cost (`cost_usd`) and your remaining balance (`balance_usd`). Files are downloaded only from GenMagic's own hosts.

The node can also be used as a tool by n8n's AI Agent, which then receives each result's URL and details.

## Credentials

1. Open [genmagic.co/get-api-key](https://genmagic.co/get-api-key?utm_source=n8n&utm_medium=integration&utm_campaign=agent-platforms). It takes you through a free account and email verification to your API key. Eligible first-time users can receive $0.50 in starter credit after email verification. The same page shows your balance and adds credit, from $5, when you need it.
2. In n8n, create a **GenMagic API** credential and paste the key. n8n checks it by reading your balance, which costs nothing.

## Usage

- **Model**: each generating operation has a model dropdown that lists GenMagic's live catalog, newest first, with each model's price. New models appear on their own. Choose **Auto** to let GenMagic pick a well-priced default, or set a model ID with an expression (Model > Get Many lists every ID).
- **Video**: rendering takes from a few seconds to a few minutes. With **Wait for Completion** on (the default), the node waits up to **Max Wait Time** and returns the clip. If the clip is still rendering by then, or if you turn waiting off, the node returns the job ID, and **Video > Get** fetches the clip later. A video is billed once, when it completes, and a failed render is never billed.
- **A finished short from one idea**: choose **Video > Make a Finished Short** and write the idea, or paste your script, which is read word for word. The node waits, usually one to three minutes, and returns the video with its title and script, ready for a YouTube, TikTok or Google Drive node. **Maximum Cost (Cents)** under **For Your Own Customer** refuses a dearer one before anything is filmed. Prices per length and model: [genmagic.co/shorts-api](https://genmagic.co/shorts-api?utm_source=n8n&utm_medium=integration&utm_campaign=agent-platforms).
- **The same ad with another presenter or product**: choose **Video > Edit**, give the link to your ad, add pictures under **Options**, and write one change: "Replace the woman with the man in the picture. He says the same words." Run it over a sheet of presenters or products and each row returns its own version of the ad. Examples and prices: [genmagic.co/replace-person-in-video](https://genmagic.co/replace-person-in-video?utm_source=n8n&utm_medium=integration&utm_campaign=agent-platforms).
- **Removing a background**: choose **Image > Remove Background**, pass the input binary field (`data` by default) or an **Image URL**, and the node returns a transparent WebP cutout at input resolution with no prompt needed.
- **Batch video and image pipelines**: choose **Batch > Create**, pass a JSON array of 1 to 12 items (up to 100 after a top-up or with a plan) from Google Sheets, Airtable, or Shopify, turn **Estimate Only** on first to check total cost and balance coverage, or set **Maximum Total Cost (Cents)** and **Webhook URL** to run the whole batch server-side without looping inside n8n. Full batch API docs: [genmagic.co/batch-video-api](https://genmagic.co/batch-video-api?utm_source=n8n&utm_medium=integration&utm_campaign=agent-platforms).
- **Working for customers of your own**: under **For Your Own Customer**, send your own ID for the customer a result is for. GenMagic keeps what each one cost you under *Your customers* in your account, where each can have a monthly limit. **Maximum Cost (Cents)** has a dearer request refused, uncharged.
- **Editing an image**: add the **Reference Images (Binary Fields)** option and name the input field that holds the image, for example `data`, then describe the change in the prompt.
- **Several references in one image**: list them comma-separated in **Reference Images (Binary Fields)** and **Reference Image URLs** (fields first, then URLs, up to 16), and say in the prompt which is which, in that order: "image 1 is the layout, image 2 and image 3 are the two characters". Models that read several pictures, such as Nano Banana and Qwen Image, follow them all.
- **Animating an image**: on Video > Generate, add **Opening Image** (a binary field or a URL) and the clip opens on that image; the prompt describes the motion. For a spoken line, pick a video model with sound and put the words in quotes.
- **Keeping characters consistent**: add **Reference Images** (comma-separated binary fields, URLs, or both, up to 9) with your characters, products or props, and say who is who in the prompt ("the doctor from the first image walks through the door from the second"). A clip follows references or opens on an image, not both. Model > Get shows `references: true` on the models made for it; with the model on Auto, one of them is chosen.
- **Output field**: generated files go into the binary field named in **Put Output File in Field** (`data` by default).

Ready-made workflows you can paste into n8n, each tested against the live API with its cost, are at [genmagic.co/n8n](https://genmagic.co/n8n?utm_source=n8n&utm_medium=integration&utm_campaign=agent-platforms): a finished short every day, a faceless YouTube Short (script, a vertical image and a voiceover for every scene) and a UGC video ad from a product photo.

Templates in n8n's own library, imported into n8n with one click:

- [Faceless YouTube Shorts in any language](https://n8n.io/workflows/22097)
- [Consistent-character episodes from a form](https://n8n.io/workflows/22248)
- [Articles into Instagram and LinkedIn carousels](https://n8n.io/workflows/22250)
- [UGC video ad variants from Google Sheets](https://n8n.io/workflows/22251)

Example workflow ideas:

- Turn new rows in a spreadsheet into product images and upload them to cloud storage.
- Write a short script with Text > Generate, voice it with Audio > Generate Speech, and add a clip from Video > Generate.
- Give an AI Agent the GenMagic node as a tool so it can make images and videos on request.
- Make UGC-style video ads from a product feed: Image > Generate puts each product photo in a creator's hands, then Video > Generate with that image as the Opening Image and a model with sound has the creator say your line. A worked example with its exact prompts is at [genmagic.co/ugc-ads](https://genmagic.co/ugc-ads?utm_source=n8n&utm_medium=integration&utm_campaign=agent-platforms).
- Produce a series with recurring characters: keep each character's image in a binary field and pass it as a Reference Image on every shot.

## Pricing

The node is free, and GenMagic is pay as you go, with no subscription:

- **To start:** eligible first-time users can receive $0.50 in starter credit after email verification. Check your balance before ordering.
- **After that:** each run is paid from your GenMagic balance. Top-ups start at $5 and top-up credit is valid for 12 months. For workflows that run on a schedule, a monthly plan adds more credit than it costs. Add credit on the page that gives you your key, [genmagic.co/get-api-key](https://genmagic.co/get-api-key?utm_source=n8n&utm_medium=integration&utm_campaign=agent-platforms), or at [genmagic.co/pricing](https://genmagic.co/pricing?utm_source=n8n&utm_medium=integration&utm_campaign=agent-platforms).
- **What a run costs:** you see it before and after. The model dropdowns show each model's listed price (per 1M tokens for text, per image, per minute of speech, and the lowest per-second rate for video); the exact amount a generation cost comes back with its result as `cost_usd`, together with your remaining balance as `balance_usd`. Every model's price, side by side, is on [video API pricing](https://genmagic.co/video-api-pricing?utm_source=n8n&utm_medium=integration&utm_campaign=agent-platforms) and [image API pricing](https://genmagic.co/image-api-pricing?utm_source=n8n&utm_medium=integration&utm_campaign=agent-platforms).

When a run leaves your balance too small for the next run like it, the output pane shows a hint with the monthly plan that keeps the workflow running (sized to what that run cost, with about how many runs a month it covers) and a link to a secure checkout for your account. If a run fails with "Your GenMagic balance is too low for this generation", the error says what the run costs, what your balance holds and the same plan, with a link to pay for it; then run the workflow again. Your API key and credential stay the same. Nothing is billed for a request that is refused or fails.

## Compatibility

The row workflow was tested with n8n 2.50.23. The package has no runtime dependencies.

## Resources

- [n8n community nodes documentation](https://docs.n8n.io/integrations/community-nodes/)
- [GenMagic API documentation](https://genmagic.co/developers?utm_source=n8n&utm_medium=integration&utm_campaign=agent-platforms)
- [GenMagic OpenAPI specification](https://genmagic.co/openapi.json)
- [GenMagic model library](https://genmagic.co/models?utm_source=n8n&utm_medium=integration&utm_campaign=agent-platforms)
- Support: hello@genmagic.co

## Version history

### 0.6.0

Compare a spreadsheet across three video models without a key. Check your balance and choose which rows to make under a cost limit. Requests for the same order can be retried within 24 hours.

### 0.5.2

A search for "Kling" or "shorts" in the nodes panel finds GenMagic: Kling 4.0 and Kling 4.5 Preview are in the model list, and **Video > Make a Finished Short** makes a whole short.

### 0.5.1

**Duration** opens at 4 seconds, a length the model behind **Auto** makes. A length, size or shape the chosen model does not make becomes the closest it does, and the output says so in `note`.

### 0.5.0

**Video > Edit**: change a finished video with one sentence, or put another person, product or outfit from your pictures into it.

### 0.4.0

**Video > Make a Finished Short**: an idea or a script in, one narrated video with filmed scenes, captions and music out, with its title and script.

### 0.3.0

**Account > Estimate Cost**, **Video > Create Storyboard** and **Video > Join Clips**.

### 0.2.0

**Batch** resource (`Create`, `Get`, `Get Many`, `Cancel`) for multi-item video and image pipelines (up to 12 items before purchase, 100 after a top-up or with a plan) with dry-run estimates, spend caps, and webhooks.

### 0.1.21

**For Your Own Customer** on every operation that makes something: a customer ID, so GenMagic keeps what each of your customers cost you, and a maximum cost.

### 0.1.20

**Image > Remove Background**.

### 0.1.19

The credential's connection test names the node like every other request, and the node's metadata gives its current version (2.0).

### 0.1.18

Nodes-panel search aliases updated for the current video catalog (replaced Kling with Wan and added image to video).

### 0.1.17

The hint when one run is left follows the offer GenMagic leads with for your account: the plan, or a one-off $5 top-up counted in runs like your last one.

### 0.1.16

The GenMagic API credential says up front what GenMagic costs: the $0.50 starter credit, pay as you go from $5 with no subscription, and where to add credit.

### 0.1.15

Generated images, videos and audio come back as binary data again: the node downloads files from GenMagic's media store, where new files have been kept since November 11.

### 0.1.14

A hint in the output pane when the balance covers at most one more run like the last one (the plan that keeps the workflow running, or a one-off top-up), and a link you can click to pay when a run is refused for credit.

### 0.1.8 to 0.1.13

Several reference images in Image > Generate, start and end frames and talking-photo models in Video > Generate, a 600-second default wait for video, and nodes-panel search terms. See [CHANGELOG.md](https://github.com/yumaheymans/n8n-nodes-genmagic/blob/main/CHANGELOG.md).

### 0.1.7

GenMagic also shows up in the nodes panel for the model families it now runs (HeyGen, Wan, Grok Imagine, Gemini image, Qwen Image) and for what people make with it (image to video, avatar and talking-head clips, voiceovers, YouTube Shorts, faceless video, UGC). The README links to ready-made workflows.

### 0.1.6

Video > Generate takes an **Opening Image** (image-to-video) and **Reference Images** that keep characters, products and props consistent through the clip.

### 0.1.4 and 0.1.5

GenMagic is found in the nodes panel by what it makes (video, image, text to speech, music) and by the model families it runs, and it is listed under Marketing & Content and Productivity.

### 0.1.3

Each operation has its own model dropdown, so switching a node from one resource to another (Image to Audio, for example) no longer carries the previous resource's model along. Nodes saved with an earlier version keep their model and run unchanged. The model dropdowns also load before a credential is attached, from GenMagic's public model catalog.

### 0.1.2

The node identifies its own version to GenMagic correctly.

### 0.1.1

The node is listed under Marketing & Content and Productivity in the nodes panel.

### 0.1.0

First release: Image, Video, Audio, Text, Model and Account resources, live model dropdowns with prices, binary file output and AI Agent tool support.
