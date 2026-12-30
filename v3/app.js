/* Campaign page editor — interface logic */
(function () {
  'use strict';

  var CS = window.CampaignSite;

  /* The editor can be installed in more than one folder on the same site, and each folder keeps its
     own work. The stored key carries the folder the editor is running in, so a second copy starts
     empty and neither copy ever sees the other's campaign. The copy at the site root keeps the
     original key untouched, so a campaign already saved there opens exactly as it always did, and
     any folder added later gets its own storage with no change here. */
  function folderScope() {
    var path = '/';
    try { path = String((window.location && window.location.pathname) || '/'); } catch (e) { path = '/'; }
    path = path.replace(/[^/]*$/, '');
    path = path.replace(/\/{2,}/g, '/');
    path = path.replace(/\/+$/, '');
    return path === '' ? '' : path;
  }
  var FOLDER = folderScope();
  function storeKey(name) { return FOLDER ? name + '@' + FOLDER : name; }

  var STORE_KEY = storeKey('campaign-editor:v1');
  /* what the last download contained, so the next one can name the files that changed */
  var MANIFEST_KEY = storeKey('campaign-editor:manifest:v1');
  /* the campaign as it stood just before it was replaced, so a wrong click is recoverable */
  var PREV_KEY = storeKey('campaign-editor:prev:v1');
  var esc = CS.esc;

  var els = {
    form: document.getElementById('form'),
    sections: document.getElementById('sections'),
    palette: document.getElementById('palette'),
    preview: document.getElementById('preview'),
    stage: document.getElementById('preview-stage'),
    status: document.getElementById('status'),
    toast: document.getElementById('toast'),
    uploadNote: document.getElementById('upload-note'),
    name: document.getElementById('c-name'),
    accent: document.getElementById('c-accent'),
    accentHex: document.getElementById('c-accent-hex'),
    headingFont: document.getElementById('c-heading-font'),
    bodyFont: document.getElementById('c-body-font'),
    langs: document.getElementById('langs'),
    favicon: document.getElementById('camp-favicon'),
    share: document.getElementById('camp-share'),
    description: document.getElementById('c-description'),
    url: document.getElementById('c-url'),
    fileProject: document.getElementById('file-project'),
    loadModal: document.getElementById('load-modal'),
    loadChoose: document.getElementById('load-choose'),
    loadNote: document.getElementById('load-note'),
    loadChoice: document.getElementById('load-choice'),
    loadQuestion: document.getElementById('load-question'),
    loadReplace: document.getElementById('load-replace'),
    loadAdd: document.getElementById('load-add')
  };

  var state = null;
  var collapsed = new WeakSet();
    foldedItems = {};
  /* which step, point or option cards are folded away in the panel: one open at a time, like the
     sections above them. Keyed si|list|index, and wiped whenever a project is loaded. */
  var foldedItems = {};
  function clearFold(si, k) {
    var pre = si + '|' + k + '|';
    Object.keys(foldedItems).forEach(function (key) { if (key.indexOf(pre) === 0) delete foldedItems[key]; });
  }
  var editLang = null;
  var saveTimer = null;
  var previewTimer = null;
  var pendingScroll = null;
  var storageOk = true;
  var history = [];
  var histIndex = -1;
  var histBytes = 0;
  var editTimer = null;
  var HIST_MAX = 40;
  var HIST_BYTES_MAX = 12 * 1024 * 1024;
  var suppressPreview = false;
  var PV = { doc: null, win: null, edit: null, img: null, imgKey: null, bar: null };

  /* ---------------- schema ---------------- */

  var SCHEMA = {
    header: {
      label: 'Header',
      fields: [
        /* the bar carries the organisation's mark and name only: the campaign line that used to sit
           beside them is gone from the page, so there is no field for it here */
        { k: 'sticky', label: 'When the page scrolls', type: 'select', tr: false, options: [
          { v: 'yes', label: 'The bar stays at the top' },
          { v: 'no', label: 'The bar scrolls away with the page' }
        ] }
      ],
      list: {
        k: 'items', name: 'Menu link', add: 'Add a menu link',
        fields: [
          { k: 'label', label: 'Label', type: 'text' },
          { k: 'url', label: 'Link', type: 'anchorpick', tr: false, notype: true, hint: 'Pick the section this link jumps to. A word with no link shows as plain text.' }
        ],
        /* the button sits at the end of the bar, after the menu links, so its fields sit after them too */
        foot: [
          { k: 'buttonLabel', label: 'Button label', type: 'text', hint: 'Shows only when the button link below is filled in.' },
          { k: 'buttonIcon', label: 'Icon on the button', type: 'icon', tr: false, hint: 'Optional. Sits before the words. No icon unless you pick one.' },
          { k: 'buttonUrl', label: 'Button link', type: 'text' }
        ]
      }
    },
    hero: {
      label: 'Opening',
      fields: [
        { k: 'style', label: 'Style of the opening', type: 'select', tr: false, hint: 'The photo beside the text is the default. The photo behind fills the whole block, with a shade over it so the words stay readable.', options: [
          { v: 'plain', label: 'Text, with the photo beside it' },
          { v: 'cover', label: 'The photo behind the whole opening' }
        ] },
        { when: 'cover', whenKey: 'style', k: 'shade', label: 'Shade colour', type: 'select', tr: false, hint: 'Only for the photo-behind style. It starts as the campaign colour.', options: [
          { v: 'theme', label: 'The campaign colour' },
          { v: 'blue', label: 'Blue' },
          { v: 'green', label: 'Green' },
          { v: 'black', label: 'Black' },
          { v: 'custom', label: 'A colour I pick' }
        ] },
        { when: 'cover', whenKey: 'style', k: 'shadeHex', label: 'Shade colour, in hex', type: 'text', tr: false, hint: 'Only if you picked a colour yourself, like #22364f.' },
        { when: 'cover', whenKey: 'style', k: 'shadeOpacity', label: 'Shade strength', type: 'select', tr: false, hint: 'Stronger keeps the words readable over a bright photo. 80% is the default, and it is the lightest setting that still passes over a white photo with the campaign colour.', options: [
          { v: '50', label: '50%, light (can fail over a bright photo)' },
          { v: '60', label: '60%' },
          { v: '70', label: '70%' },
          { v: '80', label: '80%, the default' },
          { v: '90', label: '90%, heavy' }
        ] },
        { k: 'headline', label: 'Headline', type: 'text' },
        { k: 'standfirst', label: 'Paragraph under the headline', type: 'textarea', rows: 3, hint: 'One or two sentences saying what is at stake.' },
        { k: 'showPhoto', label: 'Photo', type: 'select', tr: false, hint: 'The picture beside the words. Turn it off for an opening that is words only; the photos stay saved. In the photo-behind style the background is its own field.', options: [
          { v: 'yes', label: 'Show the photo' },
          { v: 'no', label: 'No photo, words only' }
        ] },
        { k: 'coverPhoto', label: 'Background photo', type: 'image', noAlt: true, whenAll: [{ k: 'style', v: 'cover' }], size: '1600 × 900 or wider', hint: 'The picture behind the words, with the shade over it. Upload one or paste a link.' },
        { k: 'coverVideo', label: 'Background video link', type: 'text', tr: false, notype: true, whenAll: [{ k: 'style', v: 'cover' }], hint: 'A YouTube link, a Vimeo link or a link to a video file. A file uploaded to GitHub and linked from there works the same way. It plays silently on its own and repeats, behind the words, and the shade strength above sits over it too. A background photo still shows until it starts.' },
        { k: 'photos', label: 'Photos', type: 'photos', when: 'yes', whenKey: 'showPhoto', hint: 'One photo shows on its own. Two or more become a slider with arrows and dots.' }
      ],
      list: {
        k: 'items', name: 'Point', add: 'Add a point',
        fields: [
          { k: 'text', label: 'Point', type: 'text', rich: true, hint: 'One short line, with a dot in front of it.' }
        ],
        /* the points sit between the standfirst and the buttons on the page */
        foot: [
          { k: 'pointsNote', label: 'Paragraph under the points', type: 'textarea', rows: 3, hint: 'Optional. Sits under the points and above the buttons. Leave it empty and nothing shows.' },
          { k: 'buttonLabel', label: 'Main button label', type: 'text', hint: 'Shows only when the button link below is filled in.' },
          { k: 'buttonIcon', label: 'Icon on the main button', type: 'icon', tr: false, hint: 'Optional. Sits before the words. No icon unless you pick one.' },
          { k: 'buttonUrl', label: 'Main button link', type: 'text', tr: false },
          { k: 'button2Label', label: 'Second button label', type: 'text', hint: 'Optional. Shows only when its own link is filled in.' },
          { k: 'button2Icon', label: 'Icon on the second button', type: 'icon', tr: false, hint: 'Optional. Sits before the words. No icon unless you pick one.' },
          { k: 'button2Url', label: 'Second button link', type: 'text', tr: false },
          { k: 'small', label: 'Small line under the buttons', type: 'text' }
        ]
      }
    },
    figures: {
      label: 'Key figures',
      fields: [
        { k: 'heading', label: 'Headline', type: 'text' },
        { k: 'intro', label: 'Paragraph above the list', type: 'textarea', rows: 3, hint: 'Optional. Sits above the figures as a normal paragraph. Leave it empty and nothing shows.' },
        { k: 'layout', label: 'How the figures sit', type: 'select', tr: false, hint: 'A row of cells across the page, a stack down the page, one compact line each, or one big figure with the rest in a list. Every figure you add appears in every layout.', options: [
          { v: 'row', label: 'A row across the page' },
          { v: 'stack', label: 'A stack down the page' },
          { v: 'compact', label: 'One line each, number and label together' },
          { v: 'lead', label: 'One big, then the rest in a list' }
        ] },
        { k: 'note', label: 'Line under the figures', type: 'textarea', rows: 2, rich: true,
          hint: 'Optional. A quiet line under the figures, for example where the numbers come from. Leave it empty and nothing shows.' }
      ],
      list: {
        k: 'items', name: 'Figure', add: 'Add a figure',
        fields: [
          { k: 'value', label: 'Figure', type: 'text' },
          { k: 'label', label: 'What it means', type: 'text' },
          { k: 'url', label: 'Link', type: 'text', tr: false, hint: 'Optional. The figure and its label become a link to this address, opening in a new tab. Leave it empty and the figure is plain text.' }
        ]
      }
    },
    problem: {
      label: 'The problem',
      fields: [
        { k: 'heading', label: 'Headline', type: 'text' },
        { k: 'body', label: 'The problem in a paragraph', type: 'textarea', rows: 4 }
      ],
      list: {
        k: 'items', name: 'Timeline entry', add: 'Add a timeline entry',
        fields: [
          { k: 'when', label: 'Label (a date, or "The notification")', type: 'text' },
          { k: 'title', label: 'What happened', type: 'text' },
          { k: 'text', label: 'Detail', type: 'textarea', rows: 2 }
        ]
      }
    },
    code: {
      label: 'Custom code',
      fields: [
        { k: 'code', label: 'HTML and CSS', type: 'code', rows: 18, hint: 'Your HTML, with any CSS inside a style block. This is the whole section: there are no other fields. Script is removed as it is saved. A section you paste back becomes this block, so the usual controls no longer apply to it: it still shows and exports exactly as you pasted it.' }
      ]
    },
    stages: {
      label: 'Stage by stage',
      fields: [
        { k: 'layout', label: 'How the stages sit', type: 'select', tr: false, options: [
          { v: 'row', label: 'One row of cells across the page' },
          { v: 'grid', label: 'Two columns, every stage on the page at once' },
          { v: 'tabs', label: 'One at a time, opened from tabs' },
          { v: 'cards', label: 'One card per stage, the next riding up as you scroll' }
        ] },
        { k: 'heading', label: 'Headline', type: 'text' },
        { k: 'intro', label: 'Paragraph above the list', type: 'textarea', rows: 3, hint: 'Optional. A line under the heading, above the list. Leave it empty and nothing shows.' }
      ],
      list: {
        k: 'items', name: 'Stage', add: 'Add a stage',
        fields: [
          { k: 'label', label: 'Tab label', type: 'text', when: 'tabs' },
          { k: 'title', label: 'Stage name', type: 'text' },
          { k: 'text', label: 'What it says', type: 'textarea', rows: 2 },
          { k: 'problem', label: 'Problem', type: 'textarea', rows: 2, hint: 'Optional. One line on the problem at this stage. The card view shows it under the words with a small flag, in the brand colour. Leave it empty and nothing shows.' },
          { k: 'image', label: 'Picture (optional)', type: 'image', size: '640 \u00d7 400', hint: 'Sits under the words in the two-column grid, beside them in the card view. The card shows the picture whole, never cropped.' },
          { k: 'video', label: 'Video link', type: 'text', tr: false, notype: true, hint: 'A YouTube link, a Vimeo link or a link to a video file. It takes the picture\u2019s place in this stage, with a play button, and starts only when a reader presses it. Leave it empty to keep the picture.' }
        ],
        /* the facts and the source line are printed under the stages, so they are filled in after them */
        foot: [
          { k: 'facts', label: 'Facts line', type: 'textarea', rows: 4, when: 'grid', hint: 'The paragraph under the stages. Optional.' },
          { k: 'source', label: 'Source line', type: 'text', when: 'grid', hint: 'Where the timings come from. Optional, set quietly.' },
          { k: 'sourceUrl', label: 'Source link', type: 'text', tr: false, when: 'grid', hint: 'Optional. A full address, or #sources to jump to the Sources section. Leave it empty and the line stays plain text.' }
        ]
      }
    },
    compare: {
      label: 'Before and after',
      fields: [
        { k: 'heading', label: 'Headline', type: 'text' },
        { k: 'intro', label: 'Paragraph above the list', type: 'textarea', rows: 3, hint: 'Optional. A line under the heading, above the list. Leave it empty and nothing shows.' },
        { k: 'beforeImage', label: 'First picture', type: 'image', size: '1600 \u00d7 1000', hint: 'Shown on the left of the divider.' },
        { k: 'beforeLabel', label: 'First picture label', type: 'text' },
        { k: 'afterImage', label: 'Second picture', type: 'image', size: '1600 \u00d7 1000', hint: 'Shown on the right of the divider.' },
        { k: 'afterLabel', label: 'Second picture label', type: 'text' }
      ]
    },
    voices: {
      label: 'Voices and video',
      fields: [
        { k: 'heading', label: 'Headline', type: 'text' },
        { k: 'intro', label: 'Paragraph above the list', type: 'textarea', rows: 3, hint: 'Optional. A line under the heading, above the list. Leave it empty and nothing shows.' },
      ],
      list: {
        k: 'items', name: 'Card', add: 'Add a card',
        fields: [
          { k: 'mt', label: 'What the card holds', type: 'select', tr: false, options: [
            { v: 'video', label: 'A video' },
            { v: 'text', label: 'Words only, no player' }
          ] },
          { k: 'shape', label: 'Card shape', type: 'select', tr: false, options: [
            { v: 'wide', label: 'Wide, 16:9 (default)' },
            { v: 'tall', label: 'Tall, 9:16 reel' }
          ] },
          { k: 'photo', label: 'Photo of the person', type: 'image', size: 'A square, 400 \u00d7 400 or larger', when: 'text', whenKey: 'mt', hint: 'Optional. Shown as a small portrait above their name. Leave it empty and the card is just the name and the words.' },
          { k: 'photoShape', label: 'Photo shape', type: 'select', tr: false, when: 'text', whenKey: 'mt', options: [
            { v: 'round', label: 'Round, like a profile picture (default)' },
            { v: 'square', label: 'Square, with soft corners' }
          ] },
          { k: 'name', label: 'Name', type: 'text' },
          { k: 'quote', label: 'What they said', type: 'textarea', rows: 2, when: 'text', whenKey: 'mt' },
          { k: 'quote', label: 'What they said', type: 'textarea', rows: 2, when: 'video', whenKey: 'mt', hint: 'Leave empty if the card is only a video.' },
          { k: 'video', label: 'Video link', type: 'text', tr: false, when: 'video', whenKey: 'mt', hint: 'Paste a YouTube link. The card uses the video\u2019s own picture until you upload one below.' },
          { k: 'photo', label: 'Thumbnail', type: 'image', size: '1280 \u00d7 720 or 540 \u00d7 960', when: 'video', whenKey: 'mt', hint: 'Optional. Your picture replaces the one YouTube shows.' },
          { k: 'lang', label: 'Language', type: 'langtext', hint: 'The language they spoke. It becomes the line under the video and a button at the top of this section, so a language the campaign is not translated into still gets its own button here.' }
        ]
      }
    },
    actions: {
      label: 'Actions',
      fields: [
        { k: 'layout', label: 'How the actions sit', type: 'select', tr: false, options: [
          { v: 'rows', label: 'One under another' },
          { v: 'buttons', label: 'A row of buttons, with numbered steps above' }
        ] },
        { k: 'heading', label: 'Headline', type: 'text' },
        { k: 'intro', label: 'Paragraph above the list', type: 'textarea', rows: 3, hint: 'Optional. A line under the heading, above the list. Leave it empty and nothing shows.' },
        { k: 'steps', label: 'Steps', type: 'textarea', rows: 3, when: 'buttons', hint: 'One step a line. They are numbered 1., 2., 3. for you.' }
      ],
      list: {
        k: 'items', name: 'Action', add: 'Add an action',
        fields: [
          { k: 'kind', label: 'What the button does', type: 'select', tr: false, options: [
            { v: 'mail', label: 'Mail: a page you made' },
            { v: 'tweet', label: 'Tweet: a page you made' },
            { v: 'link', label: 'Plain link' }
          ] },
          { k: 'icon', label: 'Icon on the button', type: 'icon', tr: false, hint: 'A mark to match the button. Optional.' },
          { k: 'title', label: 'Headline above the button', type: 'text', hint: 'The line the visitor reads first: Send an email. It is its own field, so it can say something different from the button. Leave it empty and the row shows only the button.' },
          { k: 'label', label: 'Text on the button', type: 'text', hint: 'The words on the button, which can be different from the headline: Email the Director, Sign the petition. Leave it empty and the button uses the headline.' },
          { k: 'page', label: 'The mail page', type: 'pagefile', when: 'mail', hint: 'Upload mail.html. It travels inside the export at the root, so the button finds it once the folder is on the campaign site.' },
          { k: 'page', label: 'The tweets page', type: 'pagefile', when: 'tweet', hint: 'Upload tweets.html. It travels inside the export at the root.' },
          { k: 'url', label: 'Or paste the address', type: 'text', tr: false, when: 'mail', hint: 'For a page you already host. An uploaded page above is used instead when there is one, and a pasted address is never packed.' },
          { k: 'url', label: 'Or paste the address', type: 'text', tr: false, when: 'tweet', hint: 'For a page you already host. An uploaded page above is used instead when there is one, and a pasted address is never packed.' },
          { k: 'url', label: 'Link', type: 'text', tr: false, when: 'link', hint: 'Where the button goes. With no link the button is not published.' },
          { k: 'caption', label: 'Description', type: 'text', hint: 'Optional. One line under the headline. Leave it blank and nothing shows.' }
        ]
      }
    },
    dp: {
      label: 'DP Maker',
      fields: [
        { k: 'heading', label: 'Headline', type: 'text' },
        { k: 'intro', label: 'Paragraph above the DP', type: 'textarea', rows: 2, hint: 'Optional. A line on what the visitor can do here. Leave it empty and nothing shows.' },
        { k: 'photo', label: 'Campaign photo', type: 'image', embedOnly: true, noAlt: true, size: '1080 \u00d7 1080 or larger, square', hint: 'The picture behind the DP. Nothing comes with the block: add the picture here. It is uploaded from your computer, never linked: the DP is drawn in the visitor\u2019s browser and a linked picture breaks the download.' },
        { k: 'dpLine', label: 'Line beside the name', type: 'text', defaultSize: 17, hint: 'For example \u201csupports this campaign\u201d. It follows the visitor\u2019s name around the DP\u2019s edge. The size starts at the paragraph size of the page.' },
        { k: 'previewLabel', label: 'Caption under the preview', type: 'text', hint: 'Shown under the picture, the way a campaign page labels it. Clear it and nothing shows.' },
        { k: 'dpLineFont', label: 'Line font', type: 'font', hint: 'The face for the line around the DP. Empty uses the campaign heading font.' },
        { k: 'nameLabel', label: 'Name box label', type: 'text', hint: 'The label over the box where a visitor types their name.' },
        { k: 'buttonLabel', label: 'Download button label', type: 'text' },
        { k: 'note', label: 'Note under the download', type: 'textarea', rows: 3, hint: 'Shown under the download button. The wording is there for the Instagram in-app browser. Edit it, or clear it and nothing shows.' },
        { k: 'defaultOn', label: 'A default DP as well', type: 'select', hint: 'On, the page offers a second DP with no name box, carrying a line you write here. The DP with a name stays as it is.', options: [
          { v: '', label: 'No, only the DP with a name' },
          { v: 'yes', label: 'Yes, also a default DP with no name' }
        ] },
        { k: 'defaultLine', label: 'Line on the default DP', type: 'text', when: 'yes', whenKey: 'defaultOn', hint: 'For example \u201cI support this campaign\u201d. It goes around the rim on its own, with no name.' },
        { k: 'defaultLabel', label: 'Caption under the default DP', type: 'text', when: 'yes', whenKey: 'defaultOn', hint: 'Shown under the second picture. Leave it empty and it says Default.' },
        { k: 'defaultButtonLabel', label: 'Download button on the default DP', type: 'text', when: 'yes', whenKey: 'defaultOn', hint: 'Leave it empty and it says Download the default DP.' }
      ]
    },
    share: {
      label: 'Share',
      fields: [
        { k: 'heading', label: 'Headline', type: 'text' },
        { k: 'intro', label: 'Paragraph above the list', type: 'textarea', rows: 3, hint: 'Optional. A line under the heading, above the list. Leave it empty and nothing shows.' },
        { k: 'caption', label: 'Share caption', type: 'caption', rows: 3, hint: 'The text that travels with the link. Leave it empty and the page description is used; if that is empty too, the page title.' },
        { k: 'channels', label: 'Buttons', type: 'toggles', hint: 'Untick the ones you do not want on the page.' }
      ]
    },
    toggle: {
      label: 'Before and after switch',
      fields: [
        { k: 'heading', label: 'Headline', type: 'text' },
        { k: 'intro', label: 'Paragraph above the list', type: 'textarea', rows: 3, hint: 'Optional. A line under the heading, above the list. Leave it empty and nothing shows.' },
        { k: 'beforeLabel', label: 'First button label', type: 'text', hint: 'One word: Before, In 2020, Without it.' },
        { k: 'beforeImage', label: 'First picture', type: 'image', size: '1600 \u00d7 1000' },
        { k: 'beforeText', label: 'First caption', type: 'textarea', rows: 2 },
        { k: 'afterLabel', label: 'Second button label', type: 'text' },
        { k: 'afterImage', label: 'Second picture', type: 'image', size: '1600 \u00d7 1000' },
        { k: 'afterText', label: 'Second caption', type: 'textarea', rows: 2 }
      ]
    },
    stepper: {
      label: 'Action stepper',
      fields: [
        { k: 'heading', label: 'Headline', type: 'text' },
        { k: 'intro', label: 'Paragraph above the list', type: 'textarea', rows: 3, hint: 'Optional. A line under the heading, above the list. Leave it empty and nothing shows.' }
      ],
      list: {
        k: 'items', name: 'Action', add: 'Add an action',
        fields: []
      }
    },
    cards: {
      label: 'Cards',
      fields: [
        { k: 'heading', label: 'Headline', type: 'text' },
        { k: 'intro', label: 'Paragraph above the list', type: 'textarea', rows: 3, hint: 'Optional. A line under the heading, above the list. Leave it empty and nothing shows.' },
        { k: 'style', label: 'Card style', type: 'select', tr: false, hint: 'Boxed cards sit in a frame. Plain cards sit on the page with a hairline underneath, for a row of news items.', options: [
          { v: 'boxed', label: 'Boxed' },
          { v: 'plain', label: 'Plain, hairline underneath' }
        ] }
      ],
      list: {
        k: 'items', name: 'Card', add: 'Add a card',
        fields: [
          { k: 'meta', label: 'Line above the title', type: 'text', hint: 'A date, an outlet, a place. Optional.' },
          { k: 'title', label: 'Card title', type: 'text' },
          { k: 'text', label: 'Card text', type: 'textarea', rows: 2 },
          { k: 'url', label: 'Link', type: 'text', tr: false, hint: 'Leave empty for a plain card with no link.' },
          { k: 'linkLabel', label: 'Link text', type: 'text', hint: 'Shows on the card only when there is a link above.' },
          { k: 'image', label: 'Picture (optional)', type: 'image', size: '720 \u00d7 480' }
        ]
      }
    },
    banner: {
      label: 'Banner',
      fields: [
        { k: 'heading', label: 'Headline', type: 'text', hint: 'Optional. Sits above the picture. Leave it empty and nothing shows.' },
        { k: 'intro', label: 'Paragraph above the picture', type: 'textarea', rows: 3, hint: 'Optional. A line under the headline. Leave it empty and nothing shows.' },
        { k: 'image', label: 'Picture', type: 'image', size: 'Any shape or size', hint: 'Shown across the page at its own proportions, never cropped. With no picture the banner does not show at all.' }
      ]
    },
    video: {
      label: 'Video',
      fields: [
        { k: 'heading', label: 'Headline', type: 'text', hint: 'Optional. Leave it empty and the video starts the section.' },
        { k: 'intro', label: 'Paragraph', type: 'textarea', rows: 3, hint: 'Optional. A line under the headline.' },
        { k: 'link', label: 'Video link', type: 'text', tr: false, hint: 'Paste a YouTube link. Nothing is loaded from YouTube until a visitor presses play.' },
        { k: 'shape', label: 'Shape', type: 'select', tr: false, options: [
          { v: 'auto', label: 'Automatic: a Short stands tall, anything else runs wide' },
          { v: 'wide', label: 'Wide, across the page' },
          { v: 'tall', label: 'Tall, standing at the left' }
        ] },
        { k: 'poster', label: 'Thumbnail', type: 'image', size: '1280 \u00d7 720 wide, 1080 \u00d7 1920 tall', hint: 'Optional. Your own picture instead of the one YouTube shows. The play button sits on top of it.' }
      ]
    },
    stake: {
      label: 'What is at stake',
      fields: [
        { k: 'heading', label: 'Headline', type: 'text' },
        { k: 'intro', label: 'Paragraph above the list', type: 'textarea', rows: 3, hint: 'Optional. A line under the heading, above the list. Leave it empty and nothing shows.' },
        { k: 'showNumbers', label: 'Show numbers', type: 'check', hint: 'Numbers the points 1, 2, 3 from their order. Nothing is typed and nothing is saved: move a point and the numbers follow.' }
      ],
      list: {
        k: 'items', name: 'Point', add: 'Add a point',
        fields: [
          { k: 'title', label: 'Heading', type: 'text' },
          { k: 'text', label: 'Text', type: 'textarea', rows: 2 },
          { k: 'title2', label: 'Second heading', type: 'text', hint: 'Optional. Sits under the text above, inside the same card. Leave it empty and the card looks exactly as it does now.' },
          { k: 'text2', label: 'Second paragraph', type: 'textarea', rows: 3, hint: 'Optional. Anything you want under that heading: a demand, a detail, a next step. Leave it empty and nothing shows.' },
          { k: 'image', label: 'Picture (optional)', type: 'image', size: '640 \u00d7 360' }
        ]
      },
      /* The dates block used to live here. Dates belong to the Timeline section, so the stake
         panel no longer offers them; a campaign that already has date rows still draws them,
         because the page code keeps that path. */
    },
    numbered: {
      label: 'Numbered list',
      fields: [
        { k: 'heading', label: 'Headline', type: 'text' },
        { k: 'intro', label: 'Paragraph above the list', type: 'textarea', rows: 3, hint: 'Optional. A line under the heading, above the list. Leave it empty and nothing shows.' },
        { k: 'note', label: 'Line under the headline', type: 'text', hint: 'Optional. A caveat or a label, set quietly.' }
      ],
      list: {
        k: 'items', name: 'Item', add: 'Add an item',
        fields: [
          { k: 'title', label: 'Heading', type: 'text' },
          { k: 'text', label: 'Text', type: 'textarea', rows: 2 },
          { k: 'title2', label: 'Second heading', type: 'text', hint: 'Optional. Sits under the text above, inside the same row. Leave it empty and the row looks exactly as it does now.' },
          { k: 'text2', label: 'Second paragraph', type: 'textarea', rows: 3, hint: 'Optional. Anything you want under that heading. Leave it empty and nothing shows.' },
          { k: 'image', label: 'Picture (optional)', type: 'image', size: '1600 \u00d7 1000 or wider, shown whole', hint: 'Sits above the heading. Leave it empty and the item is words only.' }
        ]
      }
    },
    cta: {
      label: 'Call to action',
      fields: [
        { k: 'heading', label: 'Headline', type: 'text' },
        { k: 'text', label: 'Text', type: 'textarea', rows: 2 },
        { k: 'buttonLabel', label: 'Button label', type: 'text', hint: 'Shows only when the button link below is filled in.' },
        { k: 'buttonIcon', label: 'Icon on the button', type: 'icon', tr: false, hint: 'Optional. Sits before the words. No icon unless you pick one.' },
        { k: 'buttonUrl', label: 'Button link', type: 'text', tr: false, hint: 'Where the button goes. Until this is filled in the button is not on the page, and the words above sit on their own.' }
      ]
    },
    timeline: {
      label: 'Timeline',
      fields: [
        { k: 'heading', label: 'Headline', type: 'text' },
        { k: 'intro', label: 'Paragraph above the list', type: 'textarea', rows: 3, hint: 'Optional. A line under the heading, above the list. Leave it empty and nothing shows.' }
      ],
      /* the note is printed under the dated rows, so the panel asks for it after them */
      foot: [
        { k: 'note', label: 'Line under the dates', type: 'text' },
        { k: 'noteLink', label: 'Words in that line to link', type: 'text', hint: 'Optional. Type words that already sit in the line.' },
        { k: 'noteUrl', label: 'Link address', type: 'text', tr: false }
      ],
      list: {
        k: 'items', name: 'Step', add: 'Add a step',
        foot: [
          { k: 'note', label: 'Line under the dates', type: 'text' },
          { k: 'noteLink', label: 'Words in that line to link', type: 'text', hint: 'Optional. Type words that already sit in the line.' },
          { k: 'noteUrl', label: 'Link address', type: 'text', tr: false }
        ],
        fields: [
          /* the year takes a link, the same way the note under it does: the words stay the same,
             only the ones he selects are wrapped in an address */
          { k: 'when', label: 'Date or label', type: 'text', rich: true,
            hint: 'A year, a date, or a short word like "Since then". Sits on the rule. Select a word to make it a link.' },
          { k: 'title', label: 'Heading (optional)', type: 'text' },
          { k: 'text', label: 'Note', type: 'textarea', rows: 3 }
        ]
      }
    },
    instagram: {
      label: 'Instagram posts',
      fields: [
        { k: 'heading', label: 'Headline', type: 'text' },
        { k: 'intro', label: 'Paragraph above the posts', type: 'textarea', rows: 3, hint: 'Optional. A line under the headline. Leave it empty and nothing shows.' }
      ],
      list: {
        k: 'items', name: 'Post', add: 'Add a post link',
        fields: [
          { k: 'url', label: 'Instagram post link', type: 'igurl', tr: false, notype: true,
            hint: 'Paste a public post or reel link, like instagram.com/p/ABC123/. Any account works. Six posts show at a time and Load more brings the next six.' }
        ]
      }
    },
    sources: {
      label: 'Sources',
      /* the headline is a plain one-liner: size, bold and italic, no link. The paragraph above the
         list and the note are prose and take a link. The table columns stay plain. */
      fields: [
        { k: 'heading', label: 'Headline', type: 'text' },
        { k: 'intro', label: 'Paragraph above the list', type: 'textarea', rows: 3, hint: 'Optional. A paragraph under the headline, above the table. Leave it empty and nothing shows.' },
        { k: 'note', label: 'Note', type: 'textarea', rows: 2, rich: true, hint: 'A line under the paragraph, above the table.' },
        /* nothing to choose here: the sources always start minimised, and the heading opens them.
           A section saved as the older folded list of links keeps drawing that way. */
      ],
      list: {
        k: 'items', name: 'Source', add: 'Add a source',
        fields: [
          { k: 'title', label: 'Source', type: 'text', notype: true, hint: 'Who published it: the newspaper, the department, the report.' },
          { k: 'meta', label: 'Date', type: 'text', notype: true, hint: 'When it was published.' },
          { k: 'articleTitle', label: 'Title', type: 'text', notype: true, hint: 'The source\u2019s own headline.' },
          { k: 'url', label: 'Link', type: 'text', tr: false, notype: true, hint: 'The address of the page. It opens in a new tab, with the arrow beside it.' },
          { k: 'arrow', label: 'Link arrow', type: 'select', tr: false, options: [
            { v: 'ne', label: '\u2197  Outgoing arrow, the default' },
            { v: 'e', label: '\u2192  Arrow to the right' },
            { v: 'box', label: '\u29c9  Box with an arrow' },
            { v: 'none', label: 'Link  Just the word' }
          ] }
        ]
      }
    }
  };

  /* the stepper offers exactly the actions the action buttons offer, one at a time */
  SCHEMA.stepper.list.fields = SCHEMA.actions.list.fields;

  /* the section-level fields of a type: its own, plus the ones a list block carries above itself
     (the dates block in What is at stake draws under the points, so its heading and note sit with it) */
  function secFields(spec) {
    if (!spec) return [];
    var f = (spec.fields || []).slice();
    [spec.list, spec.list2].forEach(function (l) { if (l && l.lead) f = f.concat(l.lead); if (l && l.foot) f = f.concat(l.foot); });
    return f;
  }

  /* any section can be a place a menu link jumps to. The word typed here becomes the section's id,
     so a menu link ending in #demands lands on it. */
  Object.keys(SCHEMA).forEach(function (t) {
    if (t === 'header' || t === 'footer') return;
    var f = SCHEMA[t] && SCHEMA[t].fields;
    if (!f || f.some(function (x) { return x.k === 'anchor'; })) return;
    f.unshift({ k: 'anchor', label: 'Section name', type: 'anchor', tr: false,
      hint: 'The name this section answers to. Lowercase, no spaces: demands. A menu link picks it from a list, so it never has to be typed twice.' });
  });

  /* The fields he writes a sentence in get a rich box: bold and italic inside the sentence, nothing
     else. Buttons, labels, anchors, links and the one-line UI fields stay plain. */
  /* headings take it too: an italic word inside a headline reads, even where bold would not show */
  /* the three text sizes in Settings: a number in px for the heading, the paragraph and the other
     text. Empty means the design default, so the field is dropped rather than written as 0. */
  var SIZE_KEYS = { sizeHeading: 1, sizeParagraph: 1, sizeOther: 1 };
  var RICH_ONE_LINE = { heading: 1, headline: 1, title: 1 };
  /* a value a block no longer offers, kept so an older page is not silently redrawn */
  var RETIRED_CHOICES = {
    'sources.style': { list: 'A folded list of links (an older choice: the page still draws it that way)' }
  };
  /* Uppercase is for the words drawn on a button. These are the only fields that carry it: the
     action's own label, the closing block's button, the bar's button, the opening block's two
     buttons and the default DP's download button. Every other Type row is what it always was. */
  var UPPER_FIELDS = {
    'actions.label': 1,
    'cta.buttonLabel': 1,
    'header.buttonLabel': 1,
    'hero.buttonLabel': 1,
    'hero.button2Label': 1,
    'dp.defaultButtonLabel': 1
  };
  Object.keys(SCHEMA).forEach(function (type) {
    var spec = SCHEMA[type];
    var shared = CS.sharedSectionType(type);
    var sets = [secFields(spec), spec.list && spec.list.fields, spec.list2 && spec.list2.fields];
    sets.forEach(function (set) {
      if (!set) return;
      set.forEach(function (f) {
        /* a block whose text is drawn in one style still offers one case control: capitals are a
           change of case, not of face, and button text is the place it is wanted most */
        if (UPPER_FIELDS[type + '.' + f.k] && !f.linkOnly) f.upperOnly = true;
        /* a link, an address or a video is not prose: it takes no size, no bold and no italic */
        if (/Url$/.test(f.k) || f.k === 'url' || f.k === 'video' || (type === 'video' && f.k === 'link')) f.notype = true;
        /* A box that holds a paragraph or a sentence takes a link: it is the only way to point a
           word at a source. One-line headings keep bold and italic and no link; buttons, labels and
           addresses take none. */
        if ((f.type === 'textarea' || f.type === 'caption') && f.nolink !== true) f.rich = true;
        if (f.type === 'text' && RICH_ONE_LINE[f.k] && f.notype !== true) { f.rich = true; f.oneLine = true; }
        /* a link belongs in prose. A one-line heading takes none. In the DP block the words drawn
           on the canvas and on the buttons cannot carry a link either, but the paragraph above the
           DP and the note under the download are page text, so they take one like any other prose. */
        if (f.oneLine) f.nolink = true;
        if (type === 'dp' && f.type !== 'textarea') f.nolink = true;
        /* the DP's labels are drawn one style at a time (the line on the canvas, the labels in the
           page), so a word wrapped in marks could never be shown as bold. Their B and I set the
           whole field instead. */
        if (type === 'dp' && (f.k === 'dpLine' || f.k === 'nameLabel' || f.k === 'buttonLabel')) f.nomarks = true;
      });
    });
  });

  /* tone and photo corners live on every section, so they are not part of the per-type schema */
  var TONE_OPTIONS = [
    { v: 'ink', label: 'Plain' },
    { v: 'muted', label: 'Muted' },
    { v: 'paper', label: 'Dark' },
    { v: 'accent', label: 'Accent' }
  ];
  var RADIUS_OPTIONS = [
    { v: '0', label: 'Square' },
    { v: '4', label: '4 px' },
    { v: '8', label: '8 px' },
    { v: '16', label: '16 px' },
    { v: 'round', label: 'Round' }
  ];
  var SPACE_OPTIONS = [
    { v: 'small', label: 'Small' },
    { v: 'medium', label: 'Medium' },
    { v: 'large', label: 'Large' }
  ];
  var ICON_OPTIONS = CS.ICON_OPTIONS || [{ v: 'none', label: 'No icon' }];

  /* ---------------- helpers ---------------- */

  function clone(o) { return JSON.parse(JSON.stringify(o)); }

  function isState(s) {
    return !!s && typeof s === 'object' && Array.isArray(s.sections) &&
      !!s.campaign && typeof s.campaign === 'object' &&
      s.sections.every(function (x) { return x && typeof x === 'object' && typeof x.type === 'string'; });
  }

  /* a block of a type this version does not know is dropped, not fatal: the rest of the file loads and
     he is told how many were skipped. */
  function dropUnknown(s) {
    if (!s || !Array.isArray(s.sections)) return 0;
    var unknown = s.sections.filter(function (x) {
      return x && typeof x === 'object' && x.type && x.type !== 'header' && x.type !== 'footer' && !SCHEMA[x.type];
    });
    if (!unknown.length) return 0;
    s.sections = s.sections.filter(function (x) { return unknown.indexOf(x) < 0; });
    return unknown.length;
  }

  function slug(name) {
    return String(name || 'campaign').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 48) || 'campaign';
  }

  function blankState() {
    return {
      version: 2,
      campaign: { name: 'Untitled campaign', accent: '#2e4a79', headingFont: 'fraunces', bodyFont: 'system' },
      languages: ['English'], languageDetails: [{id:'English', name:'English', short:'EN', folder:'en'}],
      sections: [CS.newSection('header'), CS.newSection('hero'), CS.newSection('figures'), CS.newSection('cta')]
    };
  }

  function setStatus(text, kind) {
    els.status.textContent = text;
    if (kind) els.status.setAttribute('data-state', kind);
    else els.status.removeAttribute('data-state');
  }

  var toastTimer = null;
  function toast(msg) {
    els.toast.textContent = msg;
    els.toast.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { els.toast.hidden = true; }, 4200);
  }

  /* ---------------- undo and redo ---------------- */

  function snapshot() { return JSON.stringify(state); }

  function pushHistory(label) {
    var snap = snapshot();
    if (histIndex >= 0 && history[histIndex] && history[histIndex].snap === snap) return;
    if (histIndex < history.length - 1) {
      history.slice(histIndex + 1).forEach(function (h) { histBytes -= h.snap.length; });
      history.length = histIndex + 1;
    }
    history.push({ snap: snap, label: label || 'Change' });
    histBytes += snap.length;
    histIndex = history.length - 1;
    while ((history.length > HIST_MAX || histBytes > HIST_BYTES_MAX) && history.length > 2) {
      histBytes -= history.shift().snap.length;
      histIndex--;
    }
    updateHistoryButtons();
  }

  /* a burst of typing is one undo step, not one per keystroke */
  function markEdit(label) {
    clearTimeout(editTimer);
    editTimer = setTimeout(function () {
      editTimer = null;
      pushHistory(label || 'Edit text');
    }, 650);
  }

  function flushEdit() {
    if (!editTimer) return;
    clearTimeout(editTimer);
    editTimer = null;
    pushHistory('Edit text');
  }

  function updateHistoryButtons() {
    var u = document.getElementById('btn-undo');
    var r = document.getElementById('btn-redo');
    if (u) {
      u.disabled = histIndex <= 0;
      u.title = histIndex > 0 ? 'Undo ' + history[histIndex].label + ' (Ctrl+Z)' : 'Nothing to undo yet';
    }
    if (r) {
      r.disabled = histIndex >= history.length - 1;
      r.title = histIndex < history.length - 1 ? 'Redo ' + history[histIndex + 1].label + ' (Ctrl+Shift+Z)' : 'Nothing to redo';
    }
  }

  function restore(snap) {
    state = JSON.parse(snap);
    collapsed = new WeakSet();
    foldedItems = {};
    if (!state.languages || state.languages.indexOf(editLang) < 0) editLang = primaryLang();
    renderForm();
    renderPreview();
    save();
  }

  function undo() {
    flushEdit();
    if (histIndex <= 0) { toast('Nothing to undo yet.'); return; }
    var label = history[histIndex].label;
    histIndex--;
    restore(history[histIndex].snap);
    updateHistoryButtons();
    toast('Undone: ' + label.toLowerCase());
  }

  function redo() {
    flushEdit();
    if (histIndex >= history.length - 1) { toast('Nothing to redo.'); return; }
    histIndex++;
    restore(history[histIndex].snap);
    updateHistoryButtons();
    toast('Redone: ' + history[histIndex].label.toLowerCase());
  }

  /* ---------------- persistence ---------------- */

  function save() {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(function () {
      if (!storageOk) return;
      try {
        localStorage.setItem(STORE_KEY, JSON.stringify(state));
        setStatus('Saved in this browser', 'saved');
      } catch (err) {
        storageOk = false;
        setStatus('Not saved automatically', 'error');
        toast('This browser would not let the editor save. Use "Download site" to keep a copy of your work.');
      }
    }, 450);
  }


  /* the footer is a setting, not a block: clicking it in the page opens that setting */
  function openFooterSetting() {
    var field = document.getElementById('c-footer-text');
    if (!field) { toast('The footer text lives in Settings.'); return; }
    var node = field;
    while (node && node !== document.body) { if (node.tagName === 'DETAILS') node.open = true; node = node.parentNode; }
    if (field.closest('.field')) markPanelField(field.closest('.field'));
    field.scrollIntoView({ block: 'center' });
    field.focus();
  }

  /* the editor tells him what a video link resolves to before he publishes it */
  function videoStatus(v) {
    var s = String(v || '').trim();
    if (!s) return null;
    var yt = /(?:youtube\.com\/(?:watch\?v=|embed\/|shorts\/|live\/)|youtu\.be\/)([A-Za-z0-9_-]{6,})/.exec(s);
    if (yt) return { ok: true, text: 'YouTube video ' + yt[1] + '. The still comes from YouTube, so a thumbnail is not needed.' };
    var vm = /(?:vimeo\.com\/(?:video\/)?|player\.vimeo\.com\/video\/)(\d{5,})/.exec(s);
    if (vm) return { ok: true, text: 'Vimeo video ' + vm[1] + '. Add a thumbnail, because Vimeo does not give the page one without a call to its servers.' };
    if (/^https?:\/\/[^\s]+\.(mp4|m4v|webm|ogv|ogg)([?#]|$)/i.test(s)) return { ok: true, text: 'A link to a video file. It plays in the page player.' };
    return { ok: false, text: 'This is not a YouTube or Vimeo link, and it is not a link to a video file, so it will not play. Check the address.' };
  }

  /* a card is a video unless it says words only. Cards saved before audio was dropped
     still carry 'audio'; they have no player now, so they read as words-only. */
  function mtOf(item) {
    if (item.mt === 'text' || item.mt === 'audio') return 'text';
    return 'video';
  }

  /* one header, first on the page, whatever the campaign came in with */
  function enforceStructure(s) {
    if (!s || !Array.isArray(s.sections)) return s;
    var first = null;
    s.sections = s.sections.filter(function (sec) {
      if (!sec || sec.type !== 'header') return true;
      if (first) return false;
      first = sec;
      return true;
    });
    if (!first) { s.sections.unshift(CS.newSection('header')); return s; }
    var at = s.sections.indexOf(first);
    if (at > 0) { s.sections.splice(at, 1); s.sections.unshift(first); }
    return s;
  }

  function normalize(s) {
    s = enforceStructure(s);
    if (!Array.isArray(s.languages)) s.languages = ['English'];
    s.languages = s.languages.map(function (l) { return String(l == null ? '' : l).trim(); })
      .filter(function (l, i, a) { return !!l && !/^(?:__proto__|constructor|prototype)$/.test(l) && a.indexOf(l) === i; });
    if (!s.languages.length) s.languages = ['English'];
    if (!Array.isArray(s.languageDetails)) {
      var oldHeader = (s.sections || []).find(function (sec) { return sec.type === 'header'; });
      var extra = oldHeader && String(oldHeader.langB || '').trim();
      if (extra && s.languages.length === 1 && extra.toLowerCase() !== s.languages[0].toLowerCase() && !/^(?:__proto__|constructor|prototype)$/.test(extra)) s.languages.push(extra);
    }
    s.languageDetails = CS.languageEntries(s).map(function (d) { return {id:d.id,name:d.name,short:d.short,folder:d.folder}; });
    if (!Object.prototype.hasOwnProperty.call(s.campaign, 'footerText')) s.campaign.footerText = CS.footerText(s);
    var oldFooter = (s.sections || []).find(function (sec) { return sec.type === 'footer' && !sec.hidden; });
    if (oldFooter && oldFooter.tr && (oldFooter.tr.movement || oldFooter.tr.text)) {
      s.campaign.tr = s.campaign.tr || {};
      if (!s.campaign.tr.footerText) s.campaign.tr.footerText = oldFooter.tr.movement || oldFooter.tr.text;
    }
    s.sections = (s.sections || []).filter(function (sec) { return !sec || sec.type !== 'footer'; });
    s.sections.forEach(function (sec) {
      if (sec && sec.type === 'share') {
        /* the page-wide share message is gone: its text becomes the share section's caption */
        var shareMsg = '';
        Object.keys(s.localeMeta || {}).forEach(function (k) {
          if (!shareMsg && s.localeMeta[k] && String(s.localeMeta[k].shareText || '').trim()) shareMsg = String(s.localeMeta[k].shareText);
        });
        if (shareMsg && !String(sec.caption || '').trim()) sec.caption = shareMsg;
        Object.keys(s.localeMeta || {}).forEach(function (k) { if (s.localeMeta[k]) delete s.localeMeta[k].shareText; });
      }
      if (sec && sec.type === 'share' && sec.channels) {
        /* two copy buttons became one: it is off only if both of the old ones were off */
        if (!Object.prototype.hasOwnProperty.call(sec.channels, 'copy')) {
          sec.channels.copy = !(sec.channels.copylink === false && sec.channels.copycaption === false);
        }
        delete sec.channels.copylink;
        delete sec.channels.copycaption;
      }
      /* the letter and the post are built in the other tool now, so a button is only a label, an
         icon, a link and a caption. The composer fields and their stored text are dropped here. */
      if (sec && (sec.type === 'actions' || sec.type === 'stepper')) {
        (sec.items || []).forEach(function (row, i) {
          if (!row) return;
          if (!Object.prototype.hasOwnProperty.call(row, 'caption')) row.caption = row.reason || '';
          var prefix = 'items.' + i + '.';
          if (sec.tr && sec.tr[prefix + 'reason'] && !sec.tr[prefix + 'caption']) sec.tr[prefix + 'caption'] = Object.assign({}, sec.tr[prefix + 'reason']);
          if (row.kind !== 'mail' && row.kind !== 'tweet') row.kind = 'link';
          ['to', 'cc', 'bcc', 'subject', 'body', 'tweet', 'hashtags', 'tweetUrl', 'linkLabel', 'reason'].forEach(function (k) {
            delete row[k];
            if (sec.tr) { delete sec.tr[prefix + k]; delete sec.tr[prefix + 'alts.' + k]; }
          });
        });
      }
      /* the note under the DP download starts filled with the wording about the Instagram in-app
         browser. A campaign saved before that was so gets it once, here; after that an empty note
         is his to keep, so clearing it sticks. */
      if (sec && sec.type === 'dp') {
        if (!Object.prototype.hasOwnProperty.call(sec, 'note')) sec.note = CS.DP_NOTE;
        else if (!sec.dpNoteSeeded && !String(sec.note || '').trim()) sec.note = CS.DP_NOTE;
        sec.dpNoteSeeded = true;
      }
      if (sec && sec.type === 'sources') (sec.items || []).forEach(function (row, i) {
        if (!row) return;
        if (!Object.prototype.hasOwnProperty.call(row, 'articleTitle')) row.articleTitle = row.note || '';
        var key = 'items.' + i + '.';
        if (sec.tr && sec.tr[key + 'note'] && !sec.tr[key + 'articleTitle']) sec.tr[key + 'articleTitle'] = sec.tr[key + 'note'];
      });
    });
    /* Fraunces is the default heading face now. A campaign saved before that change was on the old
       default unless someone had picked Georgia by hand, and an old file cannot tell the two apart,
       so it moves across once; from this version on, a Georgia chosen by hand stays Georgia. */
    if (!s.version || s.version < 2) {
      if (!s.campaign.headingFont || s.campaign.headingFont === 'georgia') s.campaign.headingFont = 'fraunces';
      s.version = 2;
    }
    s.campaign.headingFont = s.campaign.headingFont || 'fraunces';
    s.campaign.bodyFont = s.campaign.bodyFont || 'system';
    /* campaigns saved before the hero slider carry a single image; make it the first photo */
    (s.sections || []).forEach(function (sec) {
      if (!sec || sec.type !== 'hero') return;
      if (!Array.isArray(sec.photos)) sec.photos = sec.image ? [sec.image] : [];
      sec.photos = sec.photos.filter(function (p) { return !!p; });
      sec.image = sec.photos[0] || '';
      /* the hero's points used to live under their own key, which left the panel fields empty
         and sent inline edits into a key nothing read. They are the standard items list now. */
      if (Array.isArray(sec.points)) {
        if (!Array.isArray(sec.items) || !sec.items.length) sec.items = sec.points;
        delete sec.points;
      }
      if (!Array.isArray(sec.items)) sec.items = [];
    });
    /* the header used to carry its own button colour. That field has no panel control any more,
       so a pinned value made the header ignore the campaign colour with nothing on screen to
       explain why. Dropped on load, so the page follows the campaign colour again. */
    (s.sections || []).forEach(function (sec) { if (sec && sec.buttonColor) delete sec.buttonColor; });
    return s;
  }

  function load() {
    try {
      var raw = localStorage.getItem(STORE_KEY);
      if (raw) {
        var parsed = JSON.parse(raw);
        if (isState(parsed)) return normalize(parsed);
      }
    } catch (err) {
      storageOk = false;
    }
    /* a first visit opens the sample campaign; a returning visit keeps the saved one above */
    if (window.CAMPAIGN_SAMPLE && isState(window.CAMPAIGN_SAMPLE)) {
      return normalize(JSON.parse(JSON.stringify(window.CAMPAIGN_SAMPLE)));
    }
    return normalize(CS.defaultState());
  }

  /* ---------------- form rendering ---------------- */

  function primaryLang() {
    return (state.languages && state.languages[0]) || 'English';
  }

  function trKey(ii, k, section) { return (ii === '' || ii === undefined ? '' : (section ? secondListKey(section, k) : 'items') + '.' + ii + '.') + k; }

  function owns(obj, key) { return !!obj && Object.prototype.hasOwnProperty.call(obj, key); }

  var LOCAL_CAMPAIGN = ['name','description','footerText'];
  function textForLanguage(host, key, value, id) {
    var set = host.tr && host.tr[key];
    return id !== primaryLang() && owns(set, id) ? String(set[id] == null ? '' : set[id]) : value;
  }
  function setLocaleText(host, key, id, value) {
    host.tr = host.tr || {};
    var set = host.tr[key] || (host.tr[key] = {});
    set[id] = value;
  }
  function altKey(ii, k) { return (ii === '' || ii === undefined ? '' : 'items.'+ii+'.') + 'alts.'+k; }

  function isTranslatable(f) {
    return (f.type === 'text' || f.type === 'textarea' || f.type === 'caption') && f.tr !== false && f.k !== 'anchor' && !/url$/i.test(f.k);
  }

  /* the same rule the page uses to turn an anchor into an id */
  function anchorSlug(v) {
    var a = String(v || '').toLowerCase().replace(/[^a-z0-9-]+/g, '-').replace(/^-+|-+$/g, '');
    return a && !/^[0-9]/.test(a) ? a : '';
  }

  function secondListKey(section, k) {
    var spec = (SCHEMA[section.type] || {}).list2;
    return spec && spec.fields.some(function (f) { return f.k === k; }) ? spec.k : 'items';
  }

  function readVal(section, ii, k) {
    if (ii === '' || ii === undefined) return section[k] || '';
    var item = (section[secondListKey(section, k)] || [])[Number(ii)];
    return item ? (item[k] || '') : '';
  }

  function readTr(section, ii, k, lang) {
    var set = section.tr && section.tr[trKey(ii, k, section)];
    return owns(set, lang) ? set[lang] : readVal(section, ii, k);
  }

  /* the icon on an action row falls back to a link mark; a plain button's icon starts on none, so
     adding the control to a button never puts a mark on a button that had none */
  function iconValue(section, ii, key) {
    var k = key || 'icon';
    var host = ii === '' ? section : ((section.items || [])[Number(ii)] || {});
    var v = String(host[k] || '');
    if (v) return v;
    return k === 'icon' ? CS.suggestIcon() : 'none';
  }

  function captionMeterText(section) {
    var own = String(section.caption || '').trim();
    var desc = String((state.campaign && state.campaign.description) || '').trim();
    var source = own ? 'your caption' : (desc ? 'the page description' : 'the page title');
    var text = CS.shareCaption(state, section);
    var tail = text.length > 200 ? ' Long captions get cut off on some platforms.' : '';
    return 'Using ' + source + ': ' + text.length + ' characters.' + tail;
  }

  /* The size of one piece of text, as a percentage of the size the block gives it. Default means
     no override at all, so nothing changes until it is touched. */
  /* one piece of text's own type: a size in pixels, bold, italic. Empty means as designed. */
  var TYPE_MIN = 10, TYPE_MAX = 200;

  function typeOf(section, key) {
    var all = (section && section.typeStyles) || {};
    return all[key] || null;
  }

  function setType(section, key, patch) {
    section.typeStyles = section.typeStyles || {};
    var cur = section.typeStyles[key] || {};
    Object.keys(patch).forEach(function (k) {
      if (patch[k] === null || patch[k] === undefined || patch[k] === '') delete cur[k];
      else cur[k] = patch[k];
    });
    if (!Object.keys(cur).length) delete section.typeStyles[key];
    else section.typeStyles[key] = cur;
  }

  function sizeKey(ii, k) { return (ii === '' || ii === undefined) ? k : 'items.' + ii + '.' + k; }

  /* What the picture shows, for a screen reader and for search. Empty stays empty: the page gets
     alt="" rather than a sentence nobody wrote. */
  function altStore(host) {
    host.alts = host.alts || {};
    return host.alts;
  }

  function altOf(host, key, fallback) {
    if (!host) return fallback || '';
    var alts = host.alts || {};
    if (Object.prototype.hasOwnProperty.call(alts, key)) return String(alts[key] || '');
    return fallback || '';
  }

  function altInputHtml(si, ii, k, section) {
    var host = (ii === '' || ii === undefined) ? section : ((section.items || [])[Number(ii)] || {});
    var cur = textForLanguage(section, altKey(ii,k), altOf(host,k,''), editLang);
    var id = 'alt-' + si + '-' + (ii === '' ? 'x' : ii) + '-' + k;
    return '<div class="field__alt"><label class="field__size-label" for="' + id + '">Picture description</label>' +
      '<input class="input input--sm" type="text" id="' + id + '" data-alt-si="' + si + '" data-alt-ii="' + (ii === '' ? '' : ii) + '" data-alt-k="' + esc(k) + '"' +
      ' value="' + esc(cur) + '" placeholder="What the photo shows" autocomplete="off"></div>';
  }

  function sizePickHtml(si, ii, f, section) {
    if (f.notype) return '';
    if (f.type !== 'text' && f.type !== 'textarea' && f.type !== 'caption') return '';
    var key = sizeKey(ii, f.k);
    var cur = typeOf(section, key) || {};
    var size = cur.size ? String(cur.size) : '';
    var id = 'fs-' + si + '-' + (ii === '' ? 'x' : ii) + '-' + f.k;
    var attrs = ' data-type-si="' + si + '" data-type-ii="' + (ii === '' ? '' : ii) + '" data-type-k="' + esc(f.k) + '"';
    /* a field with a designed size says it in the box, so the row never reads as an empty rectangle */
    var shown = f.defaultSize ? ' placeholder="' + esc(String(f.defaultSize)) + '"' : '';
    var upperBtn = f.upperOnly
      ? '<button type="button" class="type-btn type-btn--upper" data-type-upper="1"' + attrs + ' aria-pressed="' + (cur.upper ? 'true' : 'false') + '" aria-label="Uppercase for ' + esc(f.label) + '" title="Uppercase (the words are not changed, only shown in capitals)">A</button>'
      : '';
    /* a line that is small print by design keeps its style: the only control it needs is the link */
    if (f.linkOnly) {
      return '<div class="field__type">' +
        '<span class="field__size-label">Type</span>' +
        '<div class="type-row">' +
        '<button type="button" class="type-btn type-btn--link" data-type-link="1"' + attrs + ' aria-label="Link for ' + esc(f.label) + '" title="Link the selected words (Ctrl+K)">' +
        '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M10 13a5 5 0 0 0 7.1 0l2.4-2.4a5 5 0 0 0-7.1-7.1L11 4.9"/><path d="M14 11a5 5 0 0 0-7.1 0L4.5 13.4a5 5 0 0 0 7.1 7.1l1.4-1.4"/></svg></button>' +
        '</div></div>';
    }
    return '<div class="field__type">' +
      '<span class="field__size-label">Type</span>' +
      '<div class="type-row">' +
      '<input class="input input--sm type-row__size" type="number" inputmode="numeric" min="' + TYPE_MIN + '" max="' + TYPE_MAX + '" step="1"' +
      ' id="' + id + '"' + attrs + ' data-type-field="size" value="' + esc(size) + '"' + shown +
      ' aria-label="Size in pixels for ' + esc(f.label) + '">' +
      '<span class="type-row__unit">px</span>' +
      '<button type="button" class="type-btn type-btn--b" data-type-bold="1"' + attrs + ' aria-pressed="' + (cur.bold ? 'true' : 'false') + '" aria-label="Bold for ' + esc(f.label) + '">B</button>' +
      '<button type="button" class="type-btn type-btn--i" data-type-italic="1"' + attrs + ' aria-pressed="' + (cur.italic ? 'true' : 'false') + '" aria-label="Italic for ' + esc(f.label) + '">I</button>' +
      upperBtn +
      ((f.rich && !f.nolink) ? '<button type="button" class="type-btn type-btn--link" data-type-link="1"' + attrs + ' aria-label="Link for ' + esc(f.label) + '" title="Link the selected words (Ctrl+K)">' +
        '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M10 13a5 5 0 0 0 7.1 0l2.4-2.4a5 5 0 0 0-7.1-7.1L11 4.9"/><path d="M14 11a5 5 0 0 0-7.1 0L4.5 13.4a5 5 0 0 0 7.1 7.1l1.4-1.4"/></svg></button>' : '') +
      '</div></div>';
  }

  function buttonOptions(value, inherit, inherited) {
    return [["", inherit], ["filled", "Filled"], ["outline", "Outline"]].concat(inherited ? [["design", "Design default"]] : []).map(function (v) {
      return '<option value="' + v[0] + '"' + ((value || '') === v[0] ? ' selected' : '') + '>' + esc(v[1]) + '</option>';
    }).join('');
  }

  function buttonStyleHtml(si, section, slot, label, hidden) {
    var own = CS.buttonOwn(section, slot) || '';
    var id = 'button-style-' + si + '-' + slot;
    var action = section.type === 'actions' && /^item-\d+$/.test(slot);
    var i = action && (section.items || [])[Number(slot.slice(5))];
    var reason = i ? CS.actionDisabledReason(section,i) : '';
    return '<div class="field button-look" data-button-look' + (hidden ? ' hidden' : '') + '><label for="' + id + '" class="field__label"' + (reason ? ' hidden' : '') + '>' + esc(label || 'Button style') + '</label>' +
      '<select class="input" id="' + id + '" data-button-choice="' + slot + '" data-si="' + si + '"' + (reason ? ' hidden' : '') + (action ? ' aria-describedby="' + id + '-note"' : '') + '>' +
      buttonOptions(own, 'Follow section or campaign', true) + '</select>' +
      (action ? '<p class="field__status" id="' + id + '-note" data-action-style-note aria-live="polite"' + (reason ? '' : ' hidden') + '>' + esc(reason) + '</p>' : '') +
      '</div>';
  }

  function sectionButtonStyleHtml(si, section) {
    if (!/^(header|hero|cta|actions|stepper|share)$/.test(section.type)) return '';
    return '<div class="field"><label for="shared-button-' + si + '" class="field__label">Section button style</label>' +
      '<select class="input" id="shared-button-' + si + '" data-shared-button="' + si + '">' + buttonOptions(section.sharedButtonStyle, 'Follow campaign', true) + '</select></div>';
  }

  /* what the panel says under a post link: nothing yet, the post it found, or why it is not one */
  function igStatusText(raw, found) {
    var v = String(raw || '').trim();
    if (!v) return 'Paste a post or reel link. It becomes the real post on the page.';
    if (found) return 'Post found: ' + found.url;
    return 'That is not an Instagram post or reel link, so no card is drawn for it.';
  }

  function fieldHtml(si, ii, f, section, lang) {
    var id = 'f-' + si + '-' + (ii === '' ? 'x' : ii) + '-' + f.k;
    if (f.type === 'icon') {
      var iconKey = f.k || 'icon';
      var curIcon = iconValue(section, ii, iconKey);
      return '<div class="field"><label class="field__label" for="' + id + '">' + esc(f.label) + '</label>' +
        '<span class="iconpick">' +
        '<span class="iconpick__preview" data-icon-preview="' + si + '-' + (ii === '' ? 'x' : ii) + '">' + (curIcon === 'none' ? '' : CS.iconSvg(curIcon)) + '</span>' +
        '<select class="input" id="' + id + '" data-si="' + si + '" data-ii="' + (ii === '' ? '' : ii) + '" data-k="' + iconKey + '">' +
        ICON_OPTIONS.map(function (o) {
          return '<option value="' + o.v + '"' + (o.v === curIcon ? ' selected' : '') + '>' + esc(o.label) + '</option>';
        }).join('') + '</select></span>' +
        (f.hint ? '<p class="field__hint">' + esc(f.hint) + '</p>' : '') + '</div>';
    }
    if (f.type === 'select') {
      /* a choice from a fixed list */
      var choices = (f.options || []).slice();
      /* a choice that is no longer offered but is still stored: say so plainly rather than
         showing him a different answer from the one his page is drawn with */
      var keptVal = readVal(section, ii, f.k) || '';
      if (keptVal && !choices.some(function (o) { return o.v === keptVal; })) {
        var keptLabel = RETIRED_CHOICES[section.type + '.' + f.k] && RETIRED_CHOICES[section.type + '.' + f.k][keptVal];
        choices.push({ v: keptVal, label: keptLabel || (keptVal + ' (set before, still drawn this way)') });
      }
      var cur = readVal(section, ii, f.k) || (choices[0] && choices[0].v) || '';
      return '<div class="field"><label class="field__label" for="' + id + '">' + esc(f.label) + '</label>' +
        '<select class="input" id="' + id + '" data-si="' + si + '" data-ii="' + (ii === '' ? '' : ii) + '" data-k="' + f.k + '">' +
        choices.map(function (o) {
          return '<option value="' + esc(o.v) + '"' + (o.v === cur ? ' selected' : '') + '>' + esc(o.label) + '</option>';
        }).join('') + '</select>' +
        (f.hint ? '<p class="field__hint">' + esc(f.hint) + '</p>' : '') + '</div>';
    }
    var primary = readVal(section, ii, f.k);
    var translating = !!lang && lang !== primaryLang() && isTranslatable(f);
    var value = translating ? readTr(section, ii, f.k, lang) : primary;
    var follows = translating && !owns(section.tr && section.tr[trKey(ii, f.k, section)], lang);
    var data = ' data-si="' + si + '" data-ii="' + (ii === '' ? '' : ii) + '" data-k="' + f.k + '"' +
      (translating ? ' data-lang="' + esc(lang) + '"' : '');
    var label = '<label class="field__label" for="' + id + '">' + esc(f.label) +
      (follows ? '<span class="field__lang" data-follows-default>Follows default</span>' : '') + '</label>' +
      (translating ? '' : sizePickHtml(si, ii, f, section));
    var hint = f.hint ? '<p class="field__hint">' + esc(f.hint) + '</p>' : '';

    if (f.type === 'igurl') {
      /* one post link. It is checked as it is typed, so a wrong row is named here rather than
         silently left off the page */
      var igVal = String(readVal(section, ii, f.k) || '');
      var igFound = CS.igPost(igVal);
      return '<div class="field">' + label +
        '<input class="input" type="text" id="' + id + '" value="' + esc(igVal) + '" autocomplete="off" spellcheck="false"' + data + '>' +
        '<p class="field__status' + (igVal && !igFound ? ' field__status--bad' : '') + '" data-igstatus>' +
        esc(igStatusText(igVal, igFound)) + '</p>' + hint + '</div>';
    }

    if (f.type === 'caption') {
      var capBox = f.rich
        ? '<div class="rte textarea" id="' + id + '" contenteditable="true" role="textbox" aria-multiline="true" spellcheck="true"' + data + '>' + (value ? CS.rich(value) : '') + '</div>'
        : '<textarea class="textarea" rows="' + (f.rows || 3) + '" id="' + id + '"' + data + '>' + esc(value || '') + '</textarea>';
      return '<div class="field">' + label + capBox +
        '<p class="field__hint" data-meter="caption">' + captionMeterText(section) + '</p>' +
        (f.rich ? '<p class="field__hint field__hint--rich">Select a word to make it bold, italic or a link. A line break is kept too.</p>' : '') +
        hint + '</div>';
    }

    if (f.type === 'marker') {
      var mSvg = String(section.markerSvg || '');
      var mPng = String(section.markerPng || '');
      var mDef = section.markerDefault === 'bullet' ? 'bullet' : 'arrow';
      var mSize = Number(section.markerSize);
      if (!isFinite(mSize) || !mSize) mSize = 24;
      mSize = Math.min(96, Math.max(8, Math.round(mSize)));
      return '<div class="field"><span class="field__label">' + esc(f.label) + '</span>' +
        '<label class="field__label" for="' + id + '-def">Default marker</label>' +
        '<select class="input" id="' + id + '-def" data-si="' + si + '" data-ii="" data-k="markerDefault">' +
          '<option value="arrow"' + (mDef === 'arrow' ? ' selected' : '') + '>Arrow</option>' +
          '<option value="bullet"' + (mDef === 'bullet' ? ' selected' : '') + '>Round bullet</option>' +
        '</select>' +
        '<label class="field__label" for="' + id + '-size">Marker size</label>' +
        '<input class="input" type="number" id="' + id + '-size" min="8" max="96" step="1" value="' + mSize + '" placeholder="24" data-si="' + si + '" data-ii="" data-k="markerSize">' +
        '<div class="chips">' +
          '<label class="chip"><input type="file" accept=".svg,image/svg+xml" data-si="' + si + '" data-marker-file="svg" hidden><span>SVG file</span></label>' +
          '<label class="chip"><input type="file" accept="image/png,image/*" data-si="' + si + '" data-marker-file="png" hidden><span>PNG file</span></label>' +
          ((mSvg || mPng) ? '<label class="chip"><input type="checkbox" data-si="' + si + '" data-marker-clear="1"><span>Clear</span></label>' : '') +
        '</div>' +
        '<textarea class="textarea" rows="3" data-si="' + si + '" data-ii="" data-k="markerSvg" placeholder="&lt;svg viewBox=&quot;0 0 24 24&quot;&gt;...&lt;/svg&gt;" spellcheck="false">' + esc(mSvg) + '</textarea>' +
        (mPng ? '<p class="field__status">A PNG is in the slot and takes the place of the drawing above.</p>' : '') +
        '<p class="field__hint">A drawing with no colour of its own takes the bar blue. One with its own colours, and its own animation, is left exactly as drawn. A PNG is a still picture and cannot animate. The size is the marker\'s height in pixels, 8 to 96, and any drawing is scaled to it.</p>' +
        '</div>';
    }

    if (f.type === 'check') {
      var isOn = !!readVal(section, ii, f.k);
      return '<div class="field"><label class="chip"><input type="checkbox" data-si="' + si + '" data-ii="" data-ck="' + f.k + '"' + (isOn ? ' checked' : '') + '>' +
        '<span>' + esc(f.label) + '</span></label>' + hint + '</div>';
    }

    if (f.type === 'toggles') {
      var chans = section.channels || {};
      return '<div class="field"><span class="field__label">' + esc(f.label) + '</span>' +
        '<div class="chips">' + CS.SHARE_CHANNELS.map(function (c) {
          var on = chans[c.k] !== false;
          return '<label class="chip"><input type="checkbox" data-si="' + si + '" data-ii="" data-ch="' + c.k + '"' + (on ? ' checked' : '') + '>' +
            CS.iconSvg(c.icon) + '<span>' + esc(c.label) + '</span></label>';
        }).join('') + '</div>' + hint + '</div>';
    }


    if (f.type === 'photos') {
      var shots = heroPhotosOf(section);
      /* with two or more, the count line already says what happens, so the hint stays off the screen */
      var photoHint = (f.hint && shots.length < 2)
        ? '<p class="field__hint">' + esc(f.hint) + '</p>'
        : '';
      var rows = shots.map(function (p, n) {
        return '<div class="photo-row">' +
          '<span class="image-field__thumb image-field__thumb--filled"><img src="' + esc(p) + '" alt=""></span>' +
          '<div class="photo-row__body">' +
          '<span class="photo-row__name">Photo ' + (n + 1) + (n === 0 ? ' \u00b7 main' : '') + '</span>' +
          '<input class="input input--sm photo-row__alt" type="text" data-photo-alt="' + n + '" data-si="' + si + '"' +
          ' value="' + esc(textForLanguage(section, 'photoAlts.' + n, (section.photoAlts && section.photoAlts[n]) || (n === 0 ? section.alt || '' : ''), editLang)) + '" placeholder="What it shows" aria-label="Description of photo ' + (n + 1) + '">' +
          '<div class="photo-row__actions">' +
          '<label class="file-btn">' + (n === 0 ? 'Choose picture' : 'Replace') + '<input type="file" accept="image/*" data-hero-photo="' + n + '" data-si="' + si + '"></label>' +
          '<button type="button" class="btn btn--ghost" data-hero-photo-remove="' + n + '" data-si="' + si + '">Remove</button>' +
          '</div></div></div>';
      }).join('');
      /* no pictures yet: just the button, with nothing beside it */
      if (!shots.length) rows = '';
      return '<div class="field">' + label +
        '<div class="photo-list">' + rows + '</div>' +
        '<div class="photo-add">' +
        '<label class="file-btn">' + (shots.length ? 'Add another photo' : 'Add a photo') + '<input type="file" accept="image/*" data-hero-photo="add" data-si="' + si + '"></label>' +
        '<input class="input input--sm" type="text" placeholder="or paste a picture link" data-hero-photo-link="add" data-si="' + si + '" spellcheck="false" autocomplete="off" aria-label="Link to a photo">' +

        '<span class="photo-add__note">' + (shots.length > 1 ? shots.length + ' photos: the page gets arrows and dots.' : '') + '</span>' +
        '</div>' + photoHint + '</div>';
    }

    /* the section's anchor: the word its id is made from, shown small and plain */
    if (f.type === 'anchor') {
      var av = String(readVal(section, ii, f.k) || '');
      var slug = anchorSlug(av);
      var clash = slug ? state.sections.filter(function (sec, k) {
        return k !== si && anchorSlug(sec.anchor) === slug;
      }).length : 0;
      var note = !slug ? ''
        : (clash
          ? '<p class="field__status field__status--bad">Another section already uses this anchor. On the page this one becomes #' + esc(slug) + '-2.</p>'
          : '<p class="field__status">On the page: <code>#' + esc(slug) + '</code></p>');
      return '<div class="field field--anchor">' + label +
        '<div class="field--anchor__row"><span class="field--anchor__hash">#</span>' +
        '<input class="input input--sm" type="text" id="' + id + '" value="' + esc(av) + '" autocomplete="off" spellcheck="false" placeholder="demands"' + data + '></div>' +
        note + (f.hint ? '<p class="field__hint">' + esc(f.hint) + '</p>' : '') + '</div>';
    }

    /* a link that can point at one of this campaign's own sections, or at an outside address */
    if (f.type === 'anchorpick') {
      var lv = String(readVal(section, ii, f.k) || '');
      var known = {};
      var opts = [{ v: '', label: 'No link: the word is plain text' }];
      state.sections.forEach(function (sec) {
        var a = anchorSlug(sec.anchor);
        if (!a || known[a]) return;
        known[a] = 1;
        opts.push({ v: '#' + a, label: (CS.SECTION_LABELS[sec.type] || sec.type) + ' \u2014 #' + a });
      });
      var isAnchor = lv.charAt(0) === '#';
      var isOutside = lv && !isAnchor;
      if (isAnchor && !known[lv.slice(1)]) opts.push({v:lv,label:'That section is gone (' + lv + ')'});
      return '<div class="field">' + label +
        '<select class="input" id="' + id + '" data-si="' + si + '" data-ii="' + (ii === '' ? '' : ii) + '" data-k="' + f.k + '">' +
        opts.map(function (o) {
          return '<option value="' + esc(o.v) + '"' + (o.v === lv ? ' selected' : '') + '>' + esc(o.label) + '</option>';
        }).join('') +
        '<option value="__outside"' + (isOutside ? ' selected' : '') + '>An outside address\u2026</option>' +
        '</select>' +
        '<input class="input input--sm" type="text" id="' + id + '-out" value="' + esc(isOutside ? lv : '') + '" placeholder="https://\u2026"' +
        ' data-si="' + si + '" data-ii="' + (ii === '' ? '' : ii) + '" data-k="' + f.k + '" aria-label="Outside address">' +
        '<p class="field__hint">Typing an address in the second box overrides the picker.</p>' +
        '<p class="field__status field__status--bad" data-menu-warning="' + si + '.items.' + ii + '" hidden></p>' +
        (f.hint ? '<p class="field__hint">' + esc(f.hint) + '</p>' : '') + '</div>';
    }

    if (f.type === 'image') {
      var v = primary;      /* nothing chosen: the button on its own. Chosen: the picture, whole, beside it. */
      var thumb = v
        ? '<span class="image-field__thumb image-field__thumb--filled"><img src="' + esc(v) + '" alt=""></span>'
        : '';
      var remove = v
        ? '<button type="button" class="btn btn--ghost" data-act="img-remove" data-si="' + si + '" data-ii="' + (ii === '' ? '' : ii) + '" data-k="' + f.k + '">Remove</button>'
        : '';
      var sizeNote = f.size ? '<p class="field__hint">Best size: ' + esc(f.size) + '.</p>' : '';
      /* a picture the page draws on a canvas has to travel inside the page, so it is uploaded and
         never linked: a linked one would taint the canvas and the download would fail */
      var embedOnly = !!f.embedOnly;
      var linkedNow = /^(https?:)?\/\//i.test(String(v || ''));
      var embedStatus = '';
      if (embedOnly) {
        if (linkedNow) embedStatus = '<p class="field__status field__status--bad">This picture is a link. A DP is drawn in the visitor\u2019s browser, and a linked picture stops the download from saving. Upload the picture from your computer instead.</p>';
        else if (!v) embedStatus = '<p class="field__status">The DP stays off the page until this picture is added.</p>';
      }
      return '<div class="field">' + label +
        '<div class="image-field image-field--plain' + (v ? '' : ' image-field--empty') + '">' + thumb +
        '<div class="image-field__body">' +
        '<label class="file-btn">Choose picture<input type="file" accept="image/*" data-img="1" data-maxw="' + imageWidthFor(f) + '" data-si="' + si + '" data-ii="' + (ii === '' ? '' : ii) + '" data-k="' + f.k + '"></label>' +
        remove + '</div></div>' +
        (embedOnly ? embedStatus : imageLinkHtml(si, ii, f.k, v)) + sizeNote + hint +
        (f.noAlt || embedOnly ? '' : altInputHtml(si, ii, f.k, section)) + '</div>';
    }

    if (f.type === 'langtext') {
      /* a plain text box. The suggestions are this section's own languages first, then the
         campaign's, then the languages the page is likely to need; they are offered as a list
         under the box as he types, never as a control that looks like it opens. */
      var lv = String(primary || '');
      return '<div class="field">' + label +
        '<div class="langfield">' +
        '<input class="input" id="' + id + '" type="text" value="' + esc(lv) + '" placeholder="English"' + data +
        ' autocomplete="off" spellcheck="false" data-langtext="1" aria-autocomplete="list" aria-expanded="false">' +
        '<div class="langfield__list" role="listbox" aria-label="Languages" hidden></div>' +
        '</div>' +
        hint + '</div>';
    }

    if (f.type === 'pagefile') {
      var pageText = String(primary || '');
      var pageKb = pageText ? Math.max(1, Math.round(pageText.length / 1024)) : 0;
      return '<div class="field">' + label +
        '<div class="image-field image-field--plain' + (pageText ? '' : ' image-field--empty') + '">' +
        '<div class="image-field__body">' +
        (pageText ? '<p class="field__status">Page ready, ' + pageKb + ' KB.</p>' : '') +
        '<label class="file-btn">' + (pageText ? 'Replace the page' : 'Choose the page') +
        '<input type="file" accept=".html,.htm,.txt,text/html" data-pagefile="1" data-si="' + si + '" data-ii="' + (ii === '' ? '' : ii) + '" data-k="' + f.k + '"></label>' +
        (pageText ? '<button type="button" class="btn btn--quiet" data-act="page-remove" data-si="' + si + '" data-ii="' + (ii === '' ? '' : ii) + '" data-k="' + f.k + '">Remove</button>' : '') +
        '</div></div>' + hint + '</div>';
    }

    if (f.type === 'font') {
      /* one face for this piece of text: the normal body faces first, so a plain sans is easy to
         find, then the display faces the headings use. Empty keeps the campaign heading font. */
      var fv = String(readVal(section, ii, f.k) || '');
      function faceOptions(list) {
        return list.map(function (k) {
          var face = CS.FONTS[k];
          if (!face) return '';
          return '<option value="' + esc(k) + '"' + (fv === k ? ' selected' : '') + '>' + esc(face.label) + '</option>';
        }).join('');
      }
      /* Inter first, then the rest of the text faces, then the display faces */
      var bodyOrder = ['inter', 'worksans', 'plexsans', 'system'].filter(function (k) { return CS.BODY_FONTS.indexOf(k) !== -1; })
        .concat(CS.BODY_FONTS.filter(function (k) { return ['inter', 'worksans', 'plexsans', 'system'].indexOf(k) === -1; }));
      var fopts = '<option value=""' + (fv ? '' : ' selected') + '>Campaign: ' + esc(fontLabel(state.campaign.headingFont, 'heading')) + '</option>' +
        '<optgroup label="Text faces">' + faceOptions(bodyOrder) + '</optgroup>' +
        '<optgroup label="Display faces">' + faceOptions(CS.HEADING_FONTS) + '</optgroup>';
      return '<div class="field">' + label +
        '<select class="input" id="' + id + '"' + data + '>' + fopts + '</select>' + hint + '</div>';
    }

    if (f.type === 'code') {
      var codePhone = phPhone();
      return '<div class="field">' + label +
        '<textarea class="textarea textarea--code" id="' + id + '" rows="' + (f.rows || 16) + '"' + data +
        (codePhone ? ' readonly' : '') +
        ' spellcheck="false" autocapitalize="off" autocomplete="off" wrap="' + (codePhone ? 'soft' : 'off') + '"' +
        ' style="font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;font-size:.82rem;line-height:1.55;' +
        (codePhone ? 'white-space:pre-wrap;overflow-wrap:anywhere;overflow-x:hidden;' : 'white-space:pre;overflow-x:auto;') +
        'tab-size:2">' +
        esc(value || '') + '</textarea>' +
        (codePhone ? '<p class="field__hint ph-code-note">The code is edited on a desktop. It shows here so you can check it, and it is never changed by the phone.</p>' : '') +
        hint + '</div>';
    }

    var placeholder = '';
    if (f.type === 'text' && f.rich) {
      /* a heading: same box, but a line break has no place in it */
      return '<div class="field">' + label +
        '<div class="rte rte--one textarea" id="' + id + '" contenteditable="true" role="textbox" spellcheck="true" data-one-line="1"' + data + '>' +
        (value ? CS.rich(value) : '') + '</div>' +
        '<p class="field__hint field__hint--rich">' + (f.nolink ? 'Select a word and press B or I.' : 'Select a word to make it bold, italic or a link.') + '</p>' +
        hint + '</div>';
    }
    if (f.type === 'textarea' && f.rich) {
      /* the same words, in a box that can hold a bold or italic word inside them */
      return '<div class="field">' + label +
        '<div class="rte textarea" id="' + id + '" contenteditable="true" role="textbox" aria-multiline="true" spellcheck="true"' + data + '>' +
        (value ? CS.rich(value) : '') + '</div>' +
        '<p class="field__hint field__hint--rich">' + (f.linkOnly ? 'Select a word and use the link button. Only the link is kept: the line\u2019s style is set by the design.' : 'Select a word to make it bold, italic or a link. A line break is kept too.') + '</p>' +
        hint + '</div>';
    }
    if (f.type === 'textarea') {
      return '<div class="field">' + label + '<textarea class="textarea" id="' + id + '" rows="' + (f.rows || 3) + '"' + data + placeholder + '>' + esc(value) + '</textarea>' + hint + '</div>';
    }
    var buttonSlot = null;
    if (!translating) {
      if ((section.type === 'header' || section.type === 'hero' || section.type === 'cta') && f.k === 'buttonLabel') buttonSlot = 'primary';
      if (section.type === 'hero' && f.k === 'button2Label') buttonSlot = 'secondary';
      if ((section.type === 'actions' || section.type === 'stepper') && f.k === 'label' && ii !== '') buttonSlot = 'item-' + ii;
    }
    return '<div class="field">' + label + '<input class="input" type="text" id="' + id + '" value="' + esc(value) + '" autocomplete="off"' + data + (f.nomarks ? ' data-nomarks="1"' : '') + placeholder + '>' + hint + '</div>' + (buttonSlot ? buttonStyleHtml(si, section, buttonSlot) : '');
  }

  function listSpecFor(section, lk) {
    var spec = SCHEMA[section.type] || {};
    if (spec.list2 && lk && lk === spec.list2.k) return spec.list2;
    return spec.list || spec.list2 || null;
  }

  function listHtml(si, section, spec, lang) {
    var items = section[spec.k] || [];
    var out = [];
    /* a list can carry the section's own fields above it, for a block that sits below another block
       on the page: the heading and note of the dates belong with the dates, not up with the headline */
    if (spec.lead && spec.lead.length) {
      out.push('<div class="items__lead">' + spec.lead.filter(function (f) { return fieldApplies(f, section, null); })
        .map(function (f) { return fieldHtml(si, '', f, section, lang); }).join('') + '</div>');
    }
    out.push('<div class="items">');
    if (!items.length) {
      out.push('<p class="empty">Nothing here yet. Add the first one below.</p>');
    }
    items.forEach(function (item, j) {
      var name = spec.name + ' ' + (j + 1);
      var fkey = si + '|' + spec.k + '|' + j;
      var folded = !!foldedItems[fkey];
      out.push('<div class="item' + (folded ? ' item--folded' : '') + '" data-ii="' + j + '">' +
        '<div class="item__head">' +
        '<button type="button" class="item__handle" aria-label="Drag to reorder ' + esc(name) + ', or hold Alt and press the up or down arrow" title="Drag to reorder">\u28ff</button>' +
        '<button type="button" class="item__fold" data-act="item-fold" data-lk="' + spec.k + '" data-si="' + si + '" data-ii="' + j + '" aria-expanded="' + (folded ? 'false' : 'true') + '" aria-label="' + (folded ? 'Open ' : 'Fold ') + esc(name) + '" title="' + (folded ? 'Open this card' : 'Fold this card away, it stays in the page') + '">' + (folded ? '\u25b8' : '\u25be') + '</button>' +
        '<span class="item__name">' + esc(name) + '</span>' +
        '<button type="button" class="icon" data-act="item-up" data-lk="' + spec.k + '" data-si="' + si + '" data-ii="' + j + '" aria-label="Move ' + esc(name) + ' up"' + (j === 0 ? ' disabled' : '') + '>\u2191</button>' +
        '<button type="button" class="icon" data-act="item-down" data-lk="' + spec.k + '" data-si="' + si + '" data-ii="' + j + '" aria-label="Move ' + esc(name) + ' down"' + (j === items.length - 1 ? ' disabled' : '') + '>\u2193</button>' +
        '<button type="button" class="icon icon--danger" data-act="item-del" data-lk="' + spec.k + '" data-si="' + si + '" data-ii="' + j + '" aria-label="Remove ' + esc(name) + '">\u2715</button>' +
        '</div>' +
        '<div class="item__body">' +
        spec.fields.filter(function (f) { return fieldApplies(f, section, item); })
          /* hints are kept on the first card only, except where a field belongs to one card type: that
           line is the only place the panel says what the field is for */
        .map(function (f) { return fieldHtml(si, j, (j && !f.when) ? Object.assign({}, f, { hint: '' }) : f, section, lang); }).join('') +
        '</div></div>');
    });
    out.push('</div>');
    out.push('<button type="button" class="btn btn--ghost" data-act="item-add" data-lk="' + spec.k + '" data-si="' + si + '" style="margin-top:.7rem">' + esc(spec.add) + '</button>');
    /* a field that belongs to something the page draws under this block sits here, below the list */
    if (spec.foot && spec.foot.length) {
      out.push('<div class="items__foot">' + spec.foot.filter(function (f) { return fieldApplies(f, section, null); })
        .map(function (f) { return fieldHtml(si, '', f, section, lang); }).join('') + '</div>');
    }
    return out.join('');
  }


  function sectionSummary(section) {
    var spec = SCHEMA[section.type];
    if (section.hidden) return 'Hidden from the page';
    switch (section.type) {
      case 'hero': return section.headline || 'Nothing yet';
      case 'figures': return (section.items || []).length + ' figures';
      case 'problem': return section.heading || 'Nothing yet';
      case 'timeline': return (section.items || []).length + ' steps';
      case 'code': return section.code ? (function () {
        var lines = String(section.code).split('\n').length;
        return lines + (lines === 1 ? ' line of code' : ' lines of code');
      })() : 'Nothing yet';
      case 'stages': return (section.items || []).length + (section.layout === 'row' ? ' stages, one row of cells' : section.layout === 'grid' ? ' stages, two columns' : section.layout === 'cards' ? ' stages, one card each' : ' stages, one at a time');
      case 'compare': return (section.beforeLabel || section.afterLabel)
        ? [section.beforeLabel, section.afterLabel].filter(Boolean).join(' / ')
        : 'Nothing yet';
      case 'voices': return (section.items || []).length + ' cards';
      case 'instagram': return (function () {
        var rows = (section.items || []).length;
        var posts = CS.igPostsOf(section).length;
        if (!rows) return 'no posts yet, not on the page';
        if (!posts) return rows + (rows === 1 ? ' link, not a post' : ' links, none a post');
        return posts + (posts === 1 ? ' post' : ' posts') + (rows > posts ? ' \u00b7 ' + (rows - posts) + ' not a post' : '');
      })();
      case 'actions': return (section.items || []).length + ' actions';
      case 'share': return 'caption ' + CS.shareCaption(state, section).length + ' characters';
      case 'cards': return (section.items || []).length + ' cards';
      case 'numbered': return (section.items || []).length + ' items';
      case 'banner': return section.image ? 'a picture' : 'no picture, not on the page';
      case 'video': return section.link ? (section.shape === 'tall' ? 'a tall video' : 'a video') : 'no link yet, not on the page';
      case 'stake': return (section.items || []).length + ' points';
      case 'dp': return section.photo ? 'a photo, ready to download' : 'no photo yet, not on the page';
      case 'cta': return section.buttonLabel || 'Nothing yet';
      case 'sources': return (section.items || []).length + ' sources';
      case 'header': return section.brand || 'Nothing yet';
      case 'footer': return section.movement ? 'for ' + section.movement : 'no movement named';
      default: return spec.label;
    }
  }

  /* the campaign's own ground: what a section sits on until it is given one of its own */
  function campaignBg() {
    return /^#[0-9a-f]{6}$/i.test(String(state.campaign.paper || '')) ? state.campaign.paper : '#f7f3ec';
  }

  function styleRowHtml(section, si) {
    var radius = String(section.radius || '0');
    function opts(list, value) {
      return list.map(function (o) {
        return '<option value="' + o.v + '"' + (o.v === value ? ' selected' : '') + '>' + esc(o.label) + '</option>';
      }).join('');
    }
    var campBg = campaignBg();
    var ownBg = /^#[0-9a-f]{6}$/i.test(String(section.bg || '')) ? section.bg.toLowerCase() : '';
    /* a picture or a video is a background of its own, so while one is chosen the colour choices
       keep their saved values but are not drawn. The header, the footer and a custom code block keep
       the choices they always had and are offered no picture or video. */
    var bgKind = String(section.bgType || '');
    var mediaBg = bgKind === 'photo' || bgKind === 'video';
    var allowMedia = !/^(header|footer|code)$/.test(section.type);
    var bgPick = mediaBg ? bgKind : (String(section.bg || '') === 'campaign' ? 'campaign'
      : (!ownBg ? 'default' : (ownBg === '#ffffff' ? 'white' : (ownBg === '#000000' ? 'black' : 'custom'))));
    var bgChoices = [
      { v: 'default', label: 'Default' },
      { v: 'campaign', label: 'Campaign colour' },
      { v: 'white', label: 'White' },
      { v: 'black', label: 'Black' },
      { v: 'custom', label: 'Custom colour' }
    ];
    if (allowMedia) {
      bgChoices.push({ v: 'photo', label: 'A photo' });
      bgChoices.push({ v: 'video', label: 'A video' });
    }
    var ownAcc = /^#[0-9a-f]{6}$/i.test(String(section.accent || '')) ? section.accent.toLowerCase() : '';
    var campAcc = /^#[0-9a-f]{6}$/i.test(String(state.campaign.accent || '')) ? state.campaign.accent : '#2e4a79';
    var fontChoices = function (list, current, fallbackLabel) {
      var out = '<option value=""' + (current ? '' : ' selected') + '>' + esc(fallbackLabel) + '</option>';
      out += list.map(function (k) {
        return '<option value="' + k + '"' + (current === k ? ' selected' : '') + '>' + esc(CS.FONTS[k].label) + '</option>';
      }).join('');
      return out;
    };
    return '<div class="sec__style sec__style--type">' +
      '<div class="mini"><span class="mini__label">Section colour</span>' +
      '<span class="mini__color">' +
      '<input class="color color--sm" type="color" id="sacc-' + si + '" data-si="' + si + '" data-ii="" data-k="accent" value="' + (ownAcc || campAcc) + '" aria-label="Section colour">' +
      '<input class="mini__hex" type="text" id="sacchex-' + si + '" data-si="' + si + '" data-ii="" data-k="accent" value="' + esc(ownAcc) + '" placeholder="' + campAcc + '" spellcheck="false" aria-label="Section colour hex code, empty for the campaign colour" autocomplete="off">' +
      '<button type="button" class="icon icon--tiny" data-act="accent-clear" data-si="' + si + '" title="Use the campaign colour" aria-label="Use the campaign colour">\u2715</button>' +
      '</span></div>' +
      '<div class="mini"><label class="mini__label" for="sbgpick-' + si + '">Background</label>' +
      '<select class="mini__select" id="sbgpick-' + si + '" data-si="' + si + '" data-ii="" data-k="bgpick">' + opts(bgChoices, bgPick) + '</select>' +
      (bgPick === 'default' ? '' : '<button type="button" class="icon icon--tiny" data-act="bg-clear" data-si="' + si + '" title="Back to the campaign background" aria-label="Back to the campaign background">\u2715</button>') +
      '</div>' +
      (bgPick === 'custom' ? '<div class="mini"><span class="mini__label">Background colour</span>' +
        '<span class="mini__color">' +
        '<input class="color color--sm" type="color" id="sbg-' + si + '" data-si="' + si + '" data-ii="" data-k="bg" value="' + (ownBg || campBg) + '" aria-label="Section background colour">' +
        '<input class="mini__hex" type="text" id="sbghex-' + si + '" data-si="' + si + '" data-ii="" data-k="bg" value="' + esc(ownBg) + '" placeholder="' + campBg + '" spellcheck="false" aria-label="Section background hex code" autocomplete="off">' +
        '</span></div>' : '') +
      (bgPick === 'photo' ? '<div class="mini">' + fieldHtml(si, '', { k: 'bgPhoto', label: 'Background photo', type: 'image', noAlt: true, size: '1600 \u00d7 900 or wider', hint: 'The picture behind this whole section, with the darkness over it. Upload one or paste a link.' }, section, editLang) + '</div>' : '') +
      (bgPick === 'video' ? '<div class="mini">' + fieldHtml(si, '', { k: 'bgVideo', label: 'Background video link', type: 'text', tr: false, notype: true, hint: 'A YouTube link, a Vimeo link or a link to a video file. A file uploaded to GitHub and linked from there works the same way. It plays silently, on its own, and repeats.' }, section, editLang) + '</div>' : '') +
      (mediaBg ? '<div class="mini"><label class="mini__label" for="sbgshade-' + si + '">Darkness over it</label>' +
        '<select class="mini__select" id="sbgshade-' + si + '" data-si="' + si + '" data-ii="" data-k="bgShade">' +
        ['20', '30', '40', '50', '60', '70', '80', '90'].map(function (v) {
          return '<option value="' + v + '"' + (String(section.bgShade || '60') === v ? ' selected' : '') + '>' + v + '%</option>';
        }).join('') +
        '</select></div>' : '') +
      '<div class="mini"><label class="mini__label" for="hfont-' + si + '">Heading font</label>' +
      '<select class="mini__select" id="hfont-' + si + '" data-si="' + si + '" data-ii="" data-k="headingFont">' + fontChoices(CS.HEADING_FONTS, section.headingFont || '', 'Campaign: ' + fontLabel(state.campaign.headingFont, 'heading')) + '</select></div>' +
      '<div class="mini"><label class="mini__label" for="bfont-' + si + '">Text font</label>' +
      '<select class="mini__select" id="bfont-' + si + '" data-si="' + si + '" data-ii="" data-k="bodyFont">' + fontChoices(CS.BODY_FONTS, section.bodyFont || '', 'Campaign: ' + fontLabel(state.campaign.bodyFont, 'body')) + '</select></div>' +
      '</div>';
  }

  /* A field can be gated by a choice, on the section or on the card: `when` is the value it needs,
     `whenKey` names the field that holds the choice. With no whenKey, the choice is the section's own
     layout, or the card's own kind. Either way a field that does not apply is not drawn at all. */
  function choicesOf(section, item) {
    var vals = [];
    function add(src, keys) {
      if (!src) return;
      keys.forEach(function (k) { if (src[k] != null && src[k] !== '') vals.push(String(src[k])); });
    }
    add(section, ['layout', 'style', 'mt']);
    add(item, ['kind', 'mt']);
    if (item) {
      /* a button that has never been given a kind is a plain link */
      if (item.kind == null || item.kind === '') vals.push('link');
      vals.push(mtOf(item));
    }
    return vals;
  }

  function whenMatches(section, item, c) {
    var src = (item && item[c.k] != null) ? item : section;
    var val = String((src && src[c.k]) || '');
    /* a button that has never been given a kind is a plain link */
    if (c.k === 'kind' && !val) val = 'link';
    return c.not ? val !== c.v : val === c.v;
  }

  function fieldApplies(f, section, item) {
    if (f.notWhen && section.layout === f.notWhen) return false;
    if (f.whenAll && !f.whenAll.every(function (c) { return whenMatches(section, item, c); })) return false;
    if (!f.when) return true;
    if (f.whenKey === 'mt') return mtOf(item || section || {}) === f.when;
    if (f.whenKey) {
      var src = (item && item[f.whenKey] != null) ? item : section;
      return String((src && src[f.whenKey]) || '') === f.when;
    }
    return choicesOf(section, item).indexOf(f.when) !== -1;
  }

  function sectionHtml(section, si, total) {
    var spec = SCHEMA[section.type];
    var open = !collapsed.has(section);
    var lang = editLang;
    /* a custom-code section is code and nothing else, so the shared style row would only get in the way */
    /* the anchor comes first, above the style row: it is the one field that names the section, and it
       used to sit at the very bottom where he could not find it */
    var anchorField = spec.fields.filter(function (f) { return f.k === 'anchor'; })[0];
    var sharedSize = CS.sharedSectionType(section.type)
      ? '<div class="field"><label class="field__label" for="section-size-' + si + '">Section font size</label>' +
        '<input class="input input--sm" type="number" min="12" max="64" step="1" id="section-size-' + si + '" data-section-size="' + si + '" value="' + (CS.sectionTextSize(section) || '') + '" placeholder="Design default" aria-describedby="section-size-help-' + si + '">' +
        '<p class="field__hint" id="section-size-help-' + si + '">Set one size in px for this section. It scales down automatically on smaller screens. Leave blank for the design default.</p></div>'
      : '';
    var styleBits = sectionCodeRowHtml(si) + sharedSize + sectionButtonStyleHtml(si, section) + (anchorField ? fieldHtml(si, '', anchorField, section, lang) : '') +
      (section.type === 'code' ? '' : styleRowHtml(section, si));
    var contentBits = spec.fields.filter(function (f) { return f.k !== 'anchor' && fieldApplies(f, section, null); })
        .map(function (f) { return fieldHtml(si, '', f, section, lang); }).join('');
    if (spec.list) contentBits += listHtml(si, section, spec.list, lang);
    if (spec.list2) contentBits += listHtml(si, section, spec.list2, lang);
    /* on a phone the words and pictures come first and the styling sits under them: he opens a
       section to write it, not to pick a colour. The desktop keeps its own order. */
    var body = phPhone()
      ? contentBits + '<div class="ph-stylewrap"><p class="ph-stylehead">Style this section</p>' + styleBits + '</div>'
      : styleBits + contentBits;
    var name = sectionName(section, spec.label);
    /* the page has one header and one footer: either can be hidden from the published page and
       brought back, but neither can be duplicated or deleted. The row keeps its drag lock, its
       expand and its hide circle. */
    var fixedBlock = section.type === 'header' || section.type === 'footer';

    return '<li class="sec' + (section.hidden ? ' is-hidden' : '') + '" data-si="' + si + '">' +
      '<div class="sec__head">' +
      '<button type="button" class="sec__handle" data-act="drag" aria-label="Drag to reorder ' + esc(name) + ', or hold Alt and press the up or down arrow" title="Drag to reorder">\u28ff</button>' +
      '<button type="button" class="sec__toggle" data-act="toggle" data-si="' + si + '" aria-expanded="' + (open ? 'true' : 'false') + '" aria-controls="sec-body-' + si + '">' +
      '<span class="sec__title">' +
      '<span class="sec__name">' + esc(name) + '</span>' +
      ((CS.SECTION_ALIAS || {})[section.type] ? '<span class="sec__alias">' + esc(CS.SECTION_ALIAS[section.type]) + '</span>' : '') +
      '</span>' +
      (fixedBlock ? '' : '<span class="sec__summary">' + esc(sectionSummary(section)) + '</span>') +
      '<span class="sec__chev" aria-hidden="true"></span>' +
      '</button>' +
      '<div class="sec__tools">' +
      '<button type="button" class="icon" data-act="up" data-si="' + si + '" aria-label="Move ' + esc(name) + ' up"' + (si === 0 ? ' disabled' : '') + '>\u2191</button>' +
      '<button type="button" class="icon" data-act="down" data-si="' + si + '" aria-label="Move ' + esc(name) + ' down"' + (si === total - 1 ? ' disabled' : '') + '>\u2193</button>' +
      (fixedBlock ? '' : '<button type="button" class="icon" data-act="dup" data-si="' + si + '" aria-label="Duplicate the ' + esc(name) + ' section" title="Duplicate">\u29c9</button>') +
      '<button type="button" class="icon' + (section.hidden ? ' icon--on' : '') + '" data-act="hide" data-si="' + si + '" aria-label="' + (section.hidden ? 'Show' : 'Hide') + ' the ' + esc(name) + ' section" aria-pressed="' + (section.hidden ? 'true' : 'false') + '" title="' + (section.hidden ? 'Hidden: click to show' : 'Hide this section') + '">' + (section.hidden ? '\u25c9' : '\u25cc') + '</button>' +
      (fixedBlock ? '' : '<button type="button" class="icon icon--danger" data-act="del" data-si="' + si + '" aria-label="Delete the ' + esc(name) + ' section">\u2715</button>') +
      '</div>' +
      '</div>' +
      '<div class="sec__body" id="sec-body-' + si + '"' + (open ? '' : ' hidden') + '>' + body + '</div>' +
      '</li>';
  }

  /* The width a field's picture is shown at, read from the size hint the field already carries
     ("720 × 480", "1080 × 1080 or larger, square"), so an upload is stored at that width and no
     wider. A field with no size hint is stored at 1600, the widest the page uses. */
  /* The width a field's picture is stored at: twice the width the page shows it at, because a 640
     pixel card on a phone is a 1280 device pixel card on any modern screen and a 640 wide file
     looks soft there. The size hint the field already carries ("720 × 480", "1080 × 1080 or
     larger, square") gives the shown width; a field with no hint is treated as 1600, the widest
     the page uses. Nothing goes above 3200, which is twice the widest the page ever shows. */
  var UPLOAD_SCALE = 2;
  var UPLOAD_MAX = 3200;
  function imageWidthFor(f) {
    var m = /(\d{3,4})\s*[\u00d7x]\s*(\d{3,4})/.exec(String((f && f.size) || ''));
    var shown = m ? Number(m[1]) : 1600;
    if (!isFinite(shown) || shown < 320) shown = 320;
    var n = shown * UPLOAD_SCALE;
    if (n > UPLOAD_MAX) n = UPLOAD_MAX;
    return Math.round(n);
  }

  /* A picture can be uploaded or pointed at. Both write the same value, so the preview and the
     published page do not care which he used, and a linked one is never packed into the export. */
  function imageLinkHtml(si, ii, key, value) {
    var v = String(value || '');
    var linked = /^(https?:)?\/\//i.test(v);
    return '<div class="image-link">' +
      '<input class="input input--sm" type="text" id="link-' + si + '-' + (ii === '' ? 'x' : ii) + '-' + key + '"' +
      ' value="' + esc(linked ? v : '') + '" placeholder="or paste a picture link"' +
      ' data-imgurl="1" data-si="' + si + '" data-ii="' + (ii === '' ? '' : ii) + '" data-k="' + key + '"' +
      ' spellcheck="false" autocomplete="off" aria-label="Link to a picture">' +
      '<span class="image-link__note">A linked picture stays a link, so it is not packed into the export.</span>' +
      '<span class="field__status" data-imgstatus></span>' +
      '</div>';
  }

  /* the picture beside the button, kept in step with the link box without redrawing the panel
     (a redraw would take the caret out of the box mid-word) */
  function paintImageBox(t) {
    var fld = t.closest && t.closest('.field');
    var box = fld && fld.querySelector('.image-field');
    if (!box) return;
    var v = String(t.value || '').trim();
    var thumb = box.querySelector('.image-field__thumb');
    if (!v) {
      box.classList.add('image-field--empty');
      if (thumb && thumb.parentNode) thumb.parentNode.removeChild(thumb);
      return;
    }
    box.classList.remove('image-field--empty');
    if (!thumb) {
      thumb = document.createElement('span');
      thumb.className = 'image-field__thumb image-field__thumb--filled';
      var blank = document.createElement('img');
      blank.alt = '';
      thumb.appendChild(blank);
      box.insertBefore(thumb, box.firstChild);
    }
    var shown = thumb.querySelector('img');
    if (shown && shown.getAttribute('src') !== v) shown.setAttribute('src', v);
  }

  /* the share picture can also be a link: it is already hosted at the size he wants, so it is used
     as it is and never re-cut. The page icon stays upload only, because the export makes its sizes. */
  function campImageLinkHtml(key, value) {
    if (key !== 'shareImage') return '';
    var v = String(value || '');
    var linked = /^(https?:)?\/\//i.test(v);
    return '<div class="image-link">' +
      '<input class="input input--sm" type="text" value="' + esc(linked ? v : '') + '"' +
      ' placeholder="or paste a picture link" data-campimgurl="1" data-campk="' + key + '"' +
      ' spellcheck="false" autocomplete="off" aria-label="Link to the share picture">' +
      '<span class="image-link__note">A linked picture stays a link, so it is not packed into the export.</span>' +
      '<span class="field__status" data-campstatus></span>' +
      '</div>';
  }

  function paintCampImage(t) {
    var host = document.getElementById(t.getAttribute('data-campk') === 'shareImage' ? 'camp-share' : 'camp-favicon');
    if (!host) return;
    var row = host.querySelector('.image-field--og, .image-field--fav');
    if (!row) return;
    var v = String(t.value || '').trim();
    var thumb = row.querySelector('.image-field__thumb');
    if (!v) {
      row.classList.add('image-field--empty');
      if (thumb && thumb.parentNode) thumb.parentNode.removeChild(thumb);
      return;
    }
    row.classList.remove('image-field--empty');
    if (!thumb) {
      thumb = document.createElement('span');
      thumb.className = 'image-field__thumb image-field__thumb--og image-field__thumb--filled';
      var blank = document.createElement('img');
      blank.alt = '';
      thumb.appendChild(blank);
      row.insertBefore(thumb, row.firstChild);
    }
    var shown = thumb.querySelector('img');
    if (shown && shown.getAttribute('src') !== v) shown.setAttribute('src', v);
  }

  function campImageHtml(key, label, size) {
    var v = state.campaign[key] || '';
    var row = 'image-field' + (key === 'shareImage' ? ' image-field--og' : ' image-field--fav');
    var pick = '<label class="file-btn">Choose picture<input type="file" accept="image/*" data-campimg="' + key + '"></label>';
    var remove = v ? '<button type="button" class="btn btn--ghost" data-campimg-remove="' + key + '">Remove</button>' : '';
    /* nothing uploaded: the buttons on their own, at the height they keep once a picture arrives, so
       the row does not jump. No empty tile, nothing that says "no picture". */
    if (!v) return '<div class="' + row + ' image-field--empty"><div class="image-field__body">' + pick + '</div></div>' + campImageLinkHtml(key, '');
    var picture = '<span class="image-field__thumb image-field__thumb--filled"><img src="' + esc(v) + '" alt="' + esc(label) + '"></span>';
    var tiles;
    if (key === 'favicon') {
      /* the picture at the size it really appears, its caption hanging under it */
      tiles = '<span class="image-field__as">' + picture + '</span>' +
        '<span class="image-field__as"><span class="image-field__tab"><img src="' + esc(v) + '" alt=""></span>' +
        '<span class="image-field__ascap">32px</span></span>';
    } else if (key === 'shareImage') {
      tiles = '<span class="image-field__as">' +
        '<span class="image-field__thumb image-field__thumb--og image-field__thumb--filled"><img src="' + esc(v) + '" alt="' + esc(label) + '"></span>' +
        '<span class="image-field__ascap">1200 \u00d7 630 when shared</span></span>';
    } else {
      tiles = '<span class="image-field__as">' + picture + '</span>';
    }
    return '<div class="' + row + '">' + tiles + '<div class="image-field__body">' + pick + remove + '</div></div>' + campImageLinkHtml(key, v);
  }

  /* the rows added by hand: a mark, a link, and a way to take the row away. A row with no link
     leaves nothing on the page, so an empty row is harmless. */
  function renderSocialExtra() {
    var host = document.getElementById('social-extra');
    if (!host) return;
    var rows = (state.campaign.socialExtra || []);
    var choices = CS.SOCIAL_ICON_OPTIONS || [];
    host.innerHTML = rows.map(function (row, n) {
      var icon = CS.socialIconOf(row && row.icon);
      return '<div class="social-field">' +
        '<select class="input social-field__icon" data-extra-icon="' + n + '" aria-label="Mark on this link">' +
        choices.map(function (o) {
          return '<option value="' + o.v + '"' + (o.v === icon ? ' selected' : '') + '>' + esc(o.label) + '</option>';
        }).join('') + '</select>' +
        '<input class="input" type="url" data-extra-url="' + n + '" value="' + esc((row && row.url) || '') + '" placeholder="https://…" spellcheck="false" autocomplete="off" aria-label="Link address">' +
        '<button type="button" class="icon icon--tiny" data-act="social-remove" data-extra="' + n + '" title="Remove this link" aria-label="Remove this link">\u2715</button>' +
        '</div>';
    }).join('');
  }

  /* a campaign's own credit sentence, when it has one that says something */
  function campaignCredit() {
    var v = state.campaign && state.campaign.creditLine;
    return typeof v === 'string' && v.trim() !== '';
  }

  function renderCampaignImages() {
    if (els.favicon) els.favicon.innerHTML = campImageHtml('favicon', 'Page icon', 'square');
    if (els.share) els.share.innerHTML = campImageHtml('shareImage', 'Share image', '1200 × 630');
    (CS.SOCIAL_SLOTS || []).forEach(function (slot) {
      var field = document.getElementById('c-social-' + slot.k);
      if (field) field.value = CS.socialValue(state.campaign.social || null, slot);
    });
    renderSocialExtra();
    document.getElementById('c-button-style').value = state.campaign.buttonStyle || '';
    var footerField = document.getElementById('c-footer-text');
    if (footerField) {
      footerField.value = campaignCredit()
        ? String(state.campaign.creditLine)
        : textForLanguage(state.campaign, 'footerText', CS.footerText(state), editLang);
      var footerHint = document.getElementById('c-footer-hint');
      if (footerHint) footerHint.textContent = campaignCredit()
        ? 'The whole line at the bottom of the page. Leave it blank to use the standard credit.'
        : 'The words after the fixed ThereIsNoEarthB credit. Leave blank to show only the credit.';
    }
    if (els.description) els.description.value = textForLanguage(state.campaign, 'description', state.campaign.description || '', editLang);
    if (els.url) els.url.value = state.campaign.url || '';
    var altField = document.getElementById('c-share-alt');
    if (altField) altField.value = state.campaign.shareImageAlt || '';
    var orgField = document.getElementById('c-org-name');
    if (orgField) orgField.value = state.campaign.orgName || '';
  }

  /* Search and sharing, four fields with four jobs. A blank social field falls back to the
     search one, so nobody types the same sentence twice. */
  var LOCALE_META = [
    ['title','Meta title','Shown in the browser tab and in search results. Blank uses the campaign name.'],
    ['description','Meta description','The line under the title in search results. Blank uses the page\u2019s opening paragraph.'],
    ['ogTitle','Social share title','The title on the link preview card. Blank uses the meta title.'],
    ['ogDescription','Social share description','The line under the title on the link preview card. Blank uses the meta description.']
  ];

  function languageName(id) {
    var d = CS.languageEntries(state).find(function (x) { return x.id === id; });
    return d ? d.name : String(id || '');
  }

  function renderLangs() {
    var langs = CS.languageEntries(state);
    if (!langs.some(function (d) { return d.id === editLang; })) editLang = langs[0].id;
    var sel = document.getElementById('lang-edit');
    var wasMetaOpen = !!els.langs.querySelector('details[open].locale-meta');
    document.getElementById('language-edit-top').hidden = langs.length < 2;
    sel.innerHTML = langs.map(function (l) { return '<option value="' + esc(l.id) + '">' + esc(l.name + (l.id === primaryLang() ? ' (default)' : '')) + '</option>'; }).join('');
    sel.value = editLang;
    var rows = langs.map(function (l, index) {
      var id = 'locale-' + index;
      function field(key, label) {
        return '<label class="field__label" for="' + id + '-' + key + '">' + label + '</label><input class="input input--sm" id="' + id + '-' + key + '" data-locale-id="' + esc(l.id) + '" data-locale-key="' + key + '" value="' + esc(l[key]) + '">';
      }
      return '<div class="locale-card">' + field('name','Full name') + field('short','Short label') + field('folder','URL folder') +
        (index === 0 ? '<p class="field__hint">Default language, published at the root URL.</p>' :
        '<div class="locale-actions"><button type="button" class="btn btn--quiet" data-lang-default="' + esc(l.id) + '">Make default</button>' +
        '<button type="button" class="btn btn--quiet" data-lang-del="' + esc(l.id) + '">Remove</button></div>') + '</div>';
    }).join('');
    var byLang = state.localeMeta || {}, own = byLang[editLang] || {}, defaults = byLang[primaryLang()] || {};
    var meta = LOCALE_META.map(function (x) {
      var field = x[0], inherited = editLang !== primaryLang() && !String(own[field] || '').trim();
      return '<div class="field"><label class="field__label" for="locale-meta-' + field + '">' + x[1] + '</label>' +
        '<input class="input" id="locale-meta-' + field + '" data-locale-meta="' + field + '" value="' + esc(own[field] || '') + '"' +
        (inherited ? ' placeholder="' + esc(defaults[field] || 'Uses the default language') + '"' : '') + '>' +
        (x[2] ? '<p class="field__hint">' + esc(x[2]) + '</p>' : '') + '</div>';
    }).join('');
    els.langs.innerHTML = rows + '<div class="langs__add"><input class="input input--sm" type="text" id="lang-new" placeholder="Language name" autocomplete="off" aria-label="New language name">' +
      '<button type="button" class="btn btn--ghost" data-lang-add="1">Add</button></div>' +
      '<details class="locale-meta"' + (wasMetaOpen ? ' open' : '') + '><summary>Search and sharing for ' + esc(languageName(editLang)) + '</summary>' + meta + '</details>';
  }

  function renderForm() {
    updateRestoreButton();
    els.name.value = textForLanguage(state.campaign, 'name', state.campaign.name || '', editLang);
    if (els.accent) els.accent.value = /^#[0-9a-f]{6}$/i.test(state.campaign.accent || '') ? state.campaign.accent : '#2e4a79';
    renderThemes();
    var radiusIn = document.getElementById('c-photo-radius');
    if (radiusIn) radiusIn.value = (state.campaign.photoRadius === 0 || state.campaign.photoRadius) ? String(state.campaign.photoRadius) : '6';
    ['sizeHeading', 'sizeParagraph', 'sizeOther'].forEach(function (k) {
      var box = document.getElementById('c-' + k.replace(/[A-Z]/g, function (m) { return '-' + m.toLowerCase(); }));
      if (box) box.value = (state.campaign[k] === 0 || state.campaign[k]) ? String(state.campaign[k]) : '';
    });
    if (els.headingFont) els.headingFont.value = state.campaign.headingFont || 'fraunces';
    if (els.bodyFont) els.bodyFont.value = state.campaign.bodyFont || 'system';
    renderCampaignImages();
    renderLangs();
    els.sections.innerHTML = state.sections.map(function (s, i) {
      return sectionHtml(s, i, state.sections.length);
    }).join('');
    renderImportReport();
    phSync();
  }

  function renderFonts() {
    if (els.headingFont) {
      els.headingFont.innerHTML = CS.HEADING_FONTS.map(function (k) {
        var f = CS.FONTS[k];
        return '<option value="' + k + '">' + esc(f.label) + '</option>';
      }).join('');
    }
    if (els.bodyFont) {
      els.bodyFont.innerHTML = CS.BODY_FONTS.map(function (k) {
        var f = CS.FONTS[k];
        return '<option value="' + k + '">' + esc(f.label) + '</option>';
      }).join('');
    }
  }

  /* Three colours, and that is the whole of it. A theme is one accent colour; the fonts stay
     their own two controls. Anything else a site wants is set on that section, by hand. */
  var THEMES = [
    { id: 'blue', name: 'Blue', accent: '#2e4a79' },
    { id: 'black', name: 'Black', accent: '#1a1a1a' },
    { id: 'green', name: 'Green', accent: '#2e593e' }
  ];

  function fontLabel(key, role) {
    var f = CS.FONTS[key];
    if (f && f.role === role) return f.label;
    return role === 'heading' ? 'Georgia' : 'System';
  }

  /* WCAG contrast: 4.5:1 is the line for ordinary text, which is what a button label and a link are */
  var CONTRAST_MIN = 4.5;
  var PAPER_HEX = '#f7f3ec';
  function hexLum(hex) {
    var h = String(hex || '').replace('#', '');
    if (h.length === 3) h = h[0] + h[0] + h[1] + h[1] + h[2] + h[2];
    var c = [0, 2, 4].map(function (i) {
      var v = parseInt(h.slice(i, i + 2), 16) / 255;
      return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
    });
    return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
  }
  function contrastRatio(a, b) {
    var la = hexLum(a), lb = hexLum(b);
    var hi = Math.max(la, lb), lo = Math.min(la, lb);
    return (hi + 0.05) / (lo + 0.05);
  }
  function mixToward(hex, target, t) {
    var pa = /^#([0-9a-f]{6})$/i.exec(hex || ''), pb = /^#([0-9a-f]{6})$/i.exec(target || '');
    if (!pa || !pb) return hex;
    var out = '#';
    for (var i = 1; i < 7; i += 2) {
      var x = parseInt(pa[1].slice(i - 1, i + 1), 16), y = parseInt(pb[1].slice(i - 1, i + 1), 16);
      out += ('0' + Math.round(x + (y - x) * t).toString(16)).slice(-2);
    }
    return out;
  }
  /* the nearest shade of his own colour that reads on the paper: darker for a light colour,
     lighter for a very dark one, never a different hue */
  function nearestReadable(hex, bg, min) {
    min = min || CONTRAST_MIN;
    if (contrastRatio(hex, bg) >= min) return hex;
    var toDark = hexLum(bg) > 0.5;
    var best = hex;
    for (var step = 1; step <= 100; step++) {
      best = mixToward(hex, toDark ? '#000000' : '#ffffff', step / 100);
      if (contrastRatio(best, bg) >= min) return best;
    }
    return toDark ? '#1a1613' : '#ffffff';
  }

  function renderThemes() {
    var host = document.getElementById('themes');
    if (!host) return;
    var accent = String((state.campaign && state.campaign.accent) || '').toLowerCase();
    var onCustom = !!(state.campaign && state.campaign.customOn);
    var custom = onCustom && /^#[0-9a-f]{6}$/i.test(accent) ? accent : '';
    var shown = custom || String((state.campaign && state.campaign.customAccent) || '') || '#2e4a79';
    var cards = THEMES.map(function (t) {
      var on = t.accent.toLowerCase() === accent;
      return '<button type="button" class="theme-card' + (on ? ' is-on' : '') + '" data-theme-apply="' + t.id + '" aria-pressed="' + (on ? 'true' : 'false') + '">' +
        '<i class="theme-card__dot" style="background:' + t.accent + '"></i>' +
        '<span class="theme-card__name">' + esc(t.name) + '</span>' +
        '</button>';
    }).join('');
    /* the fourth card: his own colour, chosen from a picker or typed as a hex code below the row */
    cards += '<button type="button" class="theme-card' + (onCustom ? ' is-on' : '') + '" data-theme-apply="custom" aria-pressed="' + (onCustom ? 'true' : 'false') + '">' +
      '<i class="theme-card__dot" style="background:' + esc(shown) + '"></i>' +
      '<span class="theme-card__name">Custom</span>' +
      '</button>';
    /* a colour too faint to read is never swapped behind his back: he is told, and offered a shade */
    var faint = custom ? contrastRatio(custom, PAPER_HEX) : 0;
    var warn = (custom && faint < CONTRAST_MIN)
      ? '<p class="field__status field__status--bad" data-accent-warn>' +
        'This colour is faint to read as headings, links and numbers on the paper (' + faint.toFixed(2) + ':1, and 4.5:1 is the line). ' +
        '<button type="button" class="link-btn" data-accent-use="' + nearestReadable(custom, PAPER_HEX) + '">Use ' + nearestReadable(custom, PAPER_HEX) + '</button> instead.' +
        '</p>'
      : '';
    host.innerHTML = cards;
    /* the picker, the hex box and any warning sit under the row, never inside a swatch */
    ['[data-accent-extra]', '[data-accent-warn]'].forEach(function (sel) {
      var old = host.parentNode.querySelector(sel);
      if (old) old.parentNode.removeChild(old);
    });
    var picker = onCustom
      ? '<div class="custom-colour" data-accent-extra>' +
        '<input type="color" class="theme-card__pick" id="c-accent-pick" value="' + esc(shown) + '" aria-label="Pick a colour">' +
        '<input class="input input--sm theme-card__hex" id="c-accent-hex" type="text" value="' + esc(custom) + '" placeholder="#2e4a79" spellcheck="false" autocomplete="off" aria-label="Custom colour, hex">' +
        '</div>'
      : '';
    if (warn) host.insertAdjacentHTML('afterend', warn);
    if (picker) host.insertAdjacentHTML('afterend', picker);
  }

  function applyTheme(id) {
    if (id === 'custom') {
      setCustomAccent(state.campaign.customAccent || '#2e4a79');
      return;
    }
    var t = null;
    for (var i = 0; i < THEMES.length; i++) if (THEMES[i].id === id) t = THEMES[i];
    if (!t) return;
    state.campaign.accent = t.accent;
    state.campaign.customOn = false;
    renderForm();
    renderPreview();
    save();
    pushHistory('Apply the ' + t.name + ' theme');
    toast(t.name + ' applied. Your text and pictures are untouched.');
  }

  function setAccent(hex) {
    state.campaign.accent = hex;
    if (els.accent) els.accent.value = hex;
    setAccentHex(hex);
    renderThemes();
    schedulePreview();
    save();
    markEdit('Change the accent colour');
  }

  function setAccentHex(v) {
    if (els.accentHex && els.accentHex.tagName === 'INPUT') els.accentHex.value = v;
    else if (els.accentHex) els.accentHex.textContent = v;
  }

  var LIBRARY = {
    hero: { desc: 'Big headline, a standfirst and wide photos.', glyph: 'M3 4h18v5H3zM3 11h11v1.6H3zM3 14.4h8v1.6H3z' },
    figures: { desc: 'Key numbers, big and readable.', glyph: 'M3 4h7v7H3zM12 4h9v1.6h-9zM12 7h6v1.6h-6zM3 13h7v7H3zM12 13h9v1.6h-9zM12 16h6v1.6h-6z' },
    problem: { desc: 'A paragraph of context and a dated timeline.', glyph: 'M3 4h18v3H3zM3 9h10v1.6H3zM6 13h1.6v7H6zM9 13h12v1.6H9zM9 16h9v1.6H9z' },
    timeline: { desc: 'A dated list on a thin rule, a dot for each entry.', glyph: 'M3 4h2v16H3zM6 5h4v2H6zM6 11h4v2H6zM6 17h4v2H6zM12 5h9v2h-9zM12 11h9v2h-9zM12 17h9v2h-9z' },
    code: { desc: 'Your own HTML and CSS, exactly as you write it.', glyph: 'M9.4 4.6 4 12l5.4 7.4h2.3L6.3 12l5.4-7.4zM14.6 4.6 20 12l-5.4 7.4h-2.3L17.7 12l-5.4-7.4z' },
    stages: { desc: 'Tabs that open one stage at a time.', glyph: 'M3 4h5v3H3zM9 4h5v3H9zM15 4h6v3h-6zM3 9h18v11H3z' },
    compare: { desc: 'Two photos with a divider you can drag.', glyph: 'M3 4h8v16H3zM13 4h8v16h-8zM12 2v20h-.6V2z' },
    voices: { desc: 'Quotes and video from people, grouped by language.', glyph: 'M4 5h16v9H9l-5 5zM7 8h10v1.4H7zM7 11h7v1.4H7z' },
    instagram: { desc: 'Real Instagram posts from pasted links, three across on desktop.', glyph: 'M3 3h18v18H3zM6.5 6.5h4.2v4.2H6.5zM13 6.5h4.5v1.5H13zM13 9.5h4.5v1.5H13zM6.5 13h11v1.5h-11zM6.5 16h8v1.5h-8z' },
    actions: { desc: 'Buttons one under another, or numbered steps with a row of buttons. The panel switches between the two shapes.', glyph: 'M3 5h12v5H3zM17 5h4v5h-4zM3 12h18v1.6H3zM3 15h12v1.6H3z' },
    header: { desc: 'Logo, name, menu links and one button.', glyph: 'M3 4h4v4H3zM9 5h12v1.6H9zM9 8h7v1.4H9zM3 13h18v1.6H3zM3 17h18v1.6H3z' },
    dp: { desc: 'A profile picture your visitors can download, with their name on it.', glyph: 'M11 3a4.5 4.5 0 1 1 0 9 4.5 4.5 0 0 1 0-9zM2 22c0-5 4-9 9-9s9 4 9 9z' },
    share: { desc: 'A share caption and the channels to share on.', glyph: 'M4 4h5v5H4zM15 4h5v5h-5zM4 15h5v5H4zM15 15h5v5h-5zM9 6.5h6M6.5 9v6' },
    cards: { desc: 'A grid of linked cards with pictures.', glyph: 'M3 4h8v7H3zM13 4h8v7h-8zM3 13h8v7H3zM13 13h8v7h-8z' },
    cta: { desc: 'One clear ask and one button.', glyph: 'M3 5h18v4H3zM7 12h10v5H7z' },
    banner: { desc: 'A picture across the page, with an optional headline and paragraph above it.', glyph: 'M3 6h18v12H3zM3 6l18 12M21 6L3 18' },
    video: { desc: 'A plain video: a headline, a paragraph, then the player. Wide across the page, or tall at the left for a short.', glyph: 'M3 5h18v14H3zM10 9l5 3-5 3z' },
    stake: { desc: 'A paragraph and points with pictures, for what is at stake.', glyph: 'M3 4h18v3H3zM3 10h8v4H3zM13 10h8v4h-8zM3 16h8v4H3zM13 16h8v4h-8z' },
    numbered: { desc: 'A numbered list of asks, counted down the page.', glyph: 'M3 4h3v2H3zM8 4h13v2H8zM3 11h3v2H3zM8 11h13v2H8zM3 18h3v2H3zM8 18h13v2H8z' },
    sources: { desc: 'A collapsed list of sources and links.', glyph: 'M3 4h18v2H3zM3 8h18v1.6H3zM3 11h12v1.6H3zM3 14h18v1.6H3z' },
    toggle: { desc: 'Two pictures, one tap to switch between them.', glyph: 'M3 5h8v14H3zM13 5h8v14h-8zM9 12h6' },
    stepper: { desc: 'Choose one action, do it, then a thank you.', glyph: 'M3 4h5v5H3zM3 15h5v5H3zM12 6h9v1.6h-9zM12 17h9v1.6h-9zM12 9h6v1.6h-6z' }
  };

  /* One block can be offered twice when its two shapes look nothing alike. It is the same block
     underneath: the card only picks the layout it starts in, so the switch in the panel still works. */
  var PALETTE_VARIANTS = {};
  /* the name a block goes by when it starts in one particular shape: the second card is the same
     block, so the section list and the "added" line call it by the name on that card */
  function variantName(type, layout) {
    var list = PALETTE_VARIANTS[type] || [];
    for (var i = 0; i < list.length; i++) if (list[i].layout === layout) return list[i].name;
    return '';
  }
  function sectionName(section, fallback) {
    return variantName(section.type, section.layout) || fallback || CS.SECTION_LABELS[section.type] || section.type;
  }

  function paletteCard(type, variant) {
    var lib = LIBRARY[type] || { desc: '', glyph: 'M3 4h18v16H3z' };
    var name = (variant && variant.name) || CS.SECTION_LABELS[type];
    var desc = (variant && variant.desc) || lib.desc;
    return '<button type="button" class="lib-card" data-add="' + type + '"' +
      (variant ? ' data-layout="' + esc(variant.layout) + '"' : '') + '>' +
      '<span class="lib-card__glyph" aria-hidden="true">' +
      '<svg viewBox="0 0 24 24" width="24" height="24" fill="currentColor"><path d="' + lib.glyph + '"/></svg></span>' +
      '<span class="lib-card__name">' + esc(name) + '</span>' +
      ((CS.SECTION_ALIAS || {})[type] ? '<span class="lib-card__alias">' + esc(CS.SECTION_ALIAS[type]) + '</span>' : '') +
      '<span class="lib-card__desc">' + esc(desc) + '</span>' +
      /* the phone shows a plus on the card so it reads as something that adds. It is a cue
         inside the card, not a control: a tap anywhere on the card, the plus included, adds
         the block once */
      '<span class="lib-card__plus" aria-hidden="true">' +
      '<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round"><path d="M12 5v14M5 12h14"/></svg></span>' +
      '</button>';
  }

  function renderPalette() {
    els.palette.innerHTML = CS.SECTION_ORDER.filter(function (type) {
      /* retired blocks are not offered, but a campaign that already has one still draws and edits it */
      return !(CS.RETIRED_BLOCKS || {})[type];
    }).map(function (type) {
      var extra = (PALETTE_VARIANTS[type] || []).map(function (v) { return paletteCard(type, v); }).join('');
      return paletteCard(type, null) + extra;
    }).join('');
  }


  /* ---------------- one section's code, out and back in ----------------
     Copy gives a snippet that stands on its own: the markup with the editor's own hooks taken out, the
     campaign's colours and fonts, every style rule that touches a class it uses, and its script if it
     has one. Paste-back puts exactly what he pasted into a raw code block in the same place, because
     the editor cannot safely re-read code it did not write. */
  function sectionCodeRowHtml(si) {
    return '<div class="sec__code">' +
      '<button type="button" class="btn btn--quiet" data-act="sec-copy" data-si="' + si + '">Copy this section\u2019s code</button>' +
      '<button type="button" class="btn btn--quiet" data-act="sec-paste" data-si="' + si + '">Replace it with pasted code</button>' +
      '<p class="field__hint">Copy gives code you can paste anywhere and edit. Replace swaps this section for exactly what you paste, in the same place: it still shows and exports, but these controls stop applying to it.</p>' +
      '<div class="sec__paste" id="sec-paste-' + si + '" hidden>' +
      '<textarea class="textarea" id="sec-paste-box-' + si + '" rows="8" spellcheck="false" aria-label="Pasted section code"></textarea>' +
      '<div class="sec__paste-acts">' +
      '<button type="button" class="btn btn--danger" data-act="sec-paste-go" data-si="' + si + '">Replace this section</button>' +
      '<button type="button" class="btn btn--quiet" data-act="sec-paste-cancel" data-si="' + si + '">Keep the section as it is</button>' +
      '</div></div></div>';
  }

  /* one selector, rewritten so it works with the section standing on its own in someone else's
     page: page-level ancestors are dropped, a rule that styles the section itself keeps its
     conditions, and everything else hangs off the section's own id */
  var PAGE_ROOT_SEL = /^(html|body|main|:root)(?![\w-])/;
  function scopeSelector(sel, id, used, rootClasses) {
    if (!sel) return '';
    var tokens = sel.trim().replace(/\s*([>+~])\s*/g, ' $1 ').split(/\s+/).filter(Boolean);
    var hadPageRoot = PAGE_ROOT_SEL.test(tokens[0] || '');
    while (tokens.length && PAGE_ROOT_SEL.test(tokens[0])) {
      tokens.shift();
      if (/^[>+~]$/.test(tokens[0] || '')) tokens.shift();
    }
    /* a page-level rule that sets what everything inherits belongs on the section itself,
       so the copied block keeps the campaign's type, colour and background */
    if (!tokens.length) return hadPageRoot ? '#' + id : '';
    var first = tokens[0];
    var names = (sel.match(/\.([A-Za-z0-9_-]+)/g) || []).map(function (c) { return c.slice(1); });
    var rootish = /^(section|article|\*)/.test(first) || names.some(function (n) { return rootClasses[n]; });
    var plain = /^(h[1-6]|p|ul|ol|li|dl|dt|dd|a|img|figure|figcaption|blockquote|table|thead|tbody|tr|td|th|strong|em|b|i|span|small|button|input|textarea|label|svg|path)$/;
    if (rootish) {
      var rest = first.replace(/^(section|article|\*)/, '');
      var tail = tokens.slice(1).join(' ');
      var head = '#' + id + rest;
      return tail ? head + ' ' + tail : head;
    }
    if (!names.some(function (n) { return used[n]; }) && !plain.test(first)) return '';
    return '#' + id + ' ' + tokens.join(' ');
  }

  function scopeCssFor(css, id, used, rootClasses) {
    var src = String(css || '').replace(/\/\*[\s\S]*?\*\//g, '');
    var out = [];
    var i = 0;
    while (i < src.length) {
      var open = src.indexOf('{', i);
      if (open < 0) break;
      var prelude = src.slice(i, open).trim();
      var depth = 1, j = open + 1;
      while (j < src.length && depth > 0) {
        if (src.charAt(j) === '{') depth++;
        else if (src.charAt(j) === '}') depth--;
        j++;
      }
      var body = src.slice(open + 1, j - 1);
      if (/^@(media|supports)/.test(prelude)) {
        var inner = scopeCssFor(body, id, used, rootClasses);
        if (inner) out.push(prelude + '{' + inner + '}');
      } else if (/^:root/.test(prelude)) {
        out.push('#' + id + '{' + body + '}');
      } else if (/^@/.test(prelude)) {
        out.push(prelude + '{' + body + '}');
      } else {
        var kept = prelude.split(',').map(function (sel) { return scopeSelector(sel, id, used, rootClasses || {}); }).filter(Boolean);
        if (kept.length) out.push(kept.join(',') + '{' + body + '}');
      }
      i = j;
    }
    return out.join('\n');
  }

  function sectionSnippet(si) {
    var section = state.sections[si];
    if (!section) return '';
    var doc = null;
    try { doc = els.preview.contentDocument; } catch (err) { doc = null; }
    var node = doc && doc.querySelector('section[data-ce="' + si + '"]');
    if (!node) return '';
    var id = 'ce-' + si + '-' + (anchorSlug(section.anchor) || section.type);
    var clone = node.cloneNode(true);
    /* copied code is what a visitor sees, so nothing the editor draws around a block goes with it:
       the drag handles, the edit pen and picture buttons, any hover or selection wrapper, the
       editor's own ce- classes, and every data-ce-* hook it uses to find things again. */
    Array.prototype.forEach.call(clone.querySelectorAll(
      '.ce-grip,.ce-tools,.ce-outline,.ce-hover,.ce-placeholder,.ce-empty,.ce-drop,.ce-frame,.ce-badge,' +
      '.menu-target-unavailable'
    ), function (el) { if (el.parentNode) el.parentNode.removeChild(el); });
    [clone].concat(Array.prototype.slice.call(clone.querySelectorAll('*'))).forEach(function (el) {
      Array.prototype.slice.call(el.attributes || []).forEach(function (at) {
        if (/^data-ce/i.test(at.name) || /^data-(t|ti|field|size|lang|slot|photo|jump|item)$/i.test(at.name) ||
            /^(contenteditable|draggable|spellcheck|aria-grabbed)$/i.test(at.name)) {
          el.removeAttribute(at.name);
        }
      });
      Array.prototype.slice.call(el.classList || []).forEach(function (c) { if (/^ce-/.test(c)) el.classList.remove(c); });
      if (el.hasAttribute('class') && !String(el.getAttribute('class')).trim()) el.removeAttribute('class');
    });
    clone.setAttribute('id', id);
    var used = {};
    [clone].concat(Array.prototype.slice.call(clone.querySelectorAll('*'))).forEach(function (el) {
      Array.prototype.forEach.call(el.classList || [], function (c) { used[c] = 1; });
    });
    var css = '';
    try { css = CS.buildSite(state, { inline: false, language: editLang, imageMap: currentImages() }).css || ''; } catch (err) { css = ''; }
    var rootClasses = {};
    Array.prototype.forEach.call(clone.classList || [], function (c) { rootClasses[c] = 1; });
    var scoped = scopeCssFor(css, id, used, rootClasses);
    var fonts = '';
    try {
      var fams = [CS.FONTS[state.campaign.headingFont], CS.FONTS[state.campaign.bodyFont]]
        .filter(function (f) { return f && f.google; })
        .map(function (f) { return String(f.google).replace(/^family=/, '').replace(/&display=swap$/, ''); });
      var uniq = fams.filter(function (v, k) { return fams.indexOf(v) === k; });
      if (uniq.length) fonts = '<link rel="preconnect" href="https://fonts.googleapis.com"><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin><link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=' + uniq.join('&family=') + '&display=swap">\n';
    } catch (err) { fonts = ''; }
    var needsScript = /data-dp|data-slider|data-share|data-copy|data-video|data-vcard/.test(clone.outerHTML);
    return '<!-- one section of ' + (state.campaign.name || 'a campaign') + ', copied from the campaign editor -->\n' +
      fonts +
      '<style>\n' + scoped + '\n</style>\n' +
      clone.outerHTML + '\n' +
      (needsScript ? '<script>\n' + CS.SITE_JS + '</script>\n' : '');
  }

  /* a save started inside the preview frame is swallowed there, so the frame asks the editor
     window to do it, and only the preview frame itself can ask */
  window.addEventListener('message', function (e) {
    var d = e.data;
    if (!d || typeof d !== 'object' || d.ce !== 'save-dp' || !d.data || !d.name) return;
    var from = null;
    try { from = els.preview && els.preview.contentWindow; } catch (err) { from = null; }
    if (!from || e.source !== from) return;
    var data = String(d.data);
    if (!/^data:image\/jpeg;base64,/.test(data)) return;
    var a = document.createElement('a');
    a.href = data;
    a.download = String(d.name).replace(/[^A-Za-z0-9._-]+/g, '-');
    a.rel = 'noopener';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
  }, false);

  /* ---------------- preview ---------------- */

  function currentImages() {
    var map = {};
    state.sections.forEach(function (s, si) {
      if (s.type === 'hero') {
        heroPhotosOf(s).forEach(function (p, n) { map[n === 0 ? 'hero' : 'hero-' + (n + 1)] = p; });
        if (s.coverPhoto) map['hero-cover'] = s.coverPhoto;
      }
      if (s.bgType === 'photo' && s.bgPhoto) map['bg-' + si] = s.bgPhoto;
      if (s.type === 'stages') (s.items || []).forEach(function (i, n) { if (i.image) map['stage-' + (n + 1)] = i.image; });
      if (s.type === 'voices') (s.items || []).forEach(function (i, n) { if (i.photo) map['voice-' + (n + 1)] = i.photo; });
      if (s.type === 'cards') (s.items || []).forEach(function (i, n) { if (i.image) map['card-' + (n + 1)] = i.image; });
      if (s.type === 'numbered') (s.items || []).forEach(function (i, n) { if (i.image) map['nlist-' + (n + 1)] = i.image; });
      if (s.type === 'dp' && s.photo) map['dp-' + si] = s.photo;
      if (s.type === 'header' && s.logo) map['logo'] = s.logo;
      if (s.type === 'banner' && s.image) map['banner-' + si] = s.image;
      if (s.type === 'video' && s.poster) map['video-' + si] = s.poster;
      if (s.type === 'stake') (s.items || []).forEach(function (i, n) { if (i.image) map['stake-' + (n + 1)] = i.image; });
      if (s.type === 'compare') {
        if (s.beforeImage) map['compare-before'] = s.beforeImage;
        if (s.afterImage) map['compare-after'] = s.afterImage;
      }
      if (s.type === 'toggle') {
        if (s.beforeImage) map['toggle-before'] = s.beforeImage;
        if (s.afterImage) map['toggle-after'] = s.afterImage;
      }
    });
    return map;
  }

  /* Where he is in the preview, kept as a plain scroll offset on every scroll event. A re-render
     replaces the frame's document, which resets it to the top, so the offset is put back once the
     new page has its real height. The offset is re-applied a few times because the first attempt
     lands before the pictures and fonts have given the page its height, and the browser clamps a
     scroll past the end. */
  var previewScrollAt = 0;

  function readPreviewScroll() {
    try { return els.preview.contentWindow.scrollY || 0; } catch (e) { return 0; }
  }

  function restorePreviewScroll(target) {
    if (!target) return;
    var tries = 0;
    (function tick() {
      try {
        var win = els.preview.contentWindow;
        if (!win) return;
        if (Math.abs((win.scrollY || 0) - target) < 2 || tries > 40) return;
        /* the page may set scroll-behavior:smooth, and a smooth scroll restarted every 50ms never
           arrives; an instant one lands where it is told */
        try { win.scrollTo({ top: target, left: 0, behavior: 'instant' }); }
        catch (e) { win.scrollTo(0, target); }
      } catch (e) { return; }
      tries++;
      setTimeout(tick, 50);
    })();
  }

  /* The preview frame is a real page at a real address (preview.html), and the campaign page is
     written into it rather than handed over as a srcdoc or a blob. A frame with no address of its own
     cannot play a video: the player refuses to start and shows error 153. Writing into a real address
     keeps the address, so the player runs here exactly as it will on the published page. */
  var lastPreviewHtml = '';
  /* The preview is rebuilt on every change, and a data URI in it is parsed and decoded again each
     time: with a campaign of real photographs that is the slowest thing in the editor. A blob URL for
     the same bytes stays the same across rebuilds, so the browser reuses the picture it has already
     decoded. The download and the saved project still carry the data itself: this is only how the
     preview is handed its pictures. */
  var previewBlobs = new Map();
  var previewBlobOrder = [];
  function previewSrc(dataUrl) {
    var v = String(dataUrl || '');
    if (v.indexOf('data:') !== 0) return dataUrl;
    var hit = previewBlobs.get(v);
    if (hit) return hit;
    var url = dataUrl;
    try {
      var m = /^data:([^;,]*)(;base64)?,/.exec(v);
      if (m) {
        var body = m[2] ? atob(v.slice(m[0].length)) : decodeURIComponent(v.slice(m[0].length));
        var arr = new Uint8Array(body.length);
        for (var i = 0; i < body.length; i++) arr[i] = body.charCodeAt(i);
        url = URL.createObjectURL(new Blob([arr], { type: m[1] || 'application/octet-stream' }));
      }
    } catch (err) { url = dataUrl; }
    if (url !== dataUrl) {
      previewBlobs.set(v, url);
      previewBlobOrder.push(v);
      while (previewBlobOrder.length > 60) {
        var old = previewBlobOrder.shift();
        var oldUrl = previewBlobs.get(old);
        previewBlobs.delete(old);
        if (oldUrl) { try { URL.revokeObjectURL(oldUrl); } catch (e) {} }
      }
    }
    return url;
  }
  function previewImages() {
    var map = currentImages(), out = {};
    Object.keys(map).forEach(function (k) { out[k] = previewSrc(map[k]); });
    return out;
  }

  /* The preview's icon. The preview is a document with a tab of its own, so the tab needs a real
     picture, and it should be the picture the download writes as favicon-32.png: the project's icon
     centre-cropped to 32px exactly as the export crops it, or the bundled There Is No Earth B mark
     when no icon is uploaded. Cutting is async (the picture has to load), so the result is kept per
     icon: the preview is rebuilt on every keystroke and an unchanged icon must not be cut again. */
  var previewIconCache = { source: null, dataUrl: '', promise: null };
  function previewIconSource() {
    return String((state.campaign && state.campaign.favicon) || '');
  }
  function previewIcon() {
    var source = previewIconSource();
    if (previewIconCache.source === source && previewIconCache.promise) return previewIconCache.promise;
    var entry = { source: source, dataUrl: '', promise: null };
    entry.promise = source ? cropPng(source, 32, 32) : Promise.resolve(defaultIconPng(32));
    previewIconCache = entry;
    entry.promise.then(function (url) {
      if (previewIconCache !== entry) return;
      entry.dataUrl = url;
      /* the page may have been written before the icon was ready: write it once more with the icon */
      if (lastPreviewHtml && lastPreviewHtml.indexOf(url) === -1) schedulePreview();
    }, function () { /* an icon that cannot be read leaves the page the mark it already has */ });
    return entry.promise;
  }
  function previewIconNow() { return previewIconCache.dataUrl || ''; }

  /* ---------------- the page's own folds in the editor ----------------
     The previewed page has the same two folds a reader gets. In the editor they are the editor's
     toggles: open to begin with, foldable from the chevron end of the row, and the state he leaves
     them in is kept across the redraw that follows every edit. Pressing the heading's words still
     takes him to that field in the panel. */
  var foldStateMap = null;
  function foldState() { if (!foldStateMap) foldStateMap = {}; return foldStateMap; }
  function foldKey(det) {
    var m = String(det.className || '').match(/fold--([a-z0-9-]+)/);
    if (m) return m[1];
    var all = det.parentNode ? Array.prototype.slice.call(det.parentNode.querySelectorAll('details')) : [];
    return 'fold' + all.indexOf(det);
  }
  function applyFoldState(doc) {
    if (!doc) return;
    Array.prototype.forEach.call(doc.querySelectorAll('details.fold'), function (det) {
      var k = foldKey(det);
      if (Object.prototype.hasOwnProperty.call(foldState(), k)) det.open = !!foldState()[k];
    });
  }

  function renderPreview() {
    if (suppressPreview) return;
    previewIcon();
    var site = CS.buildSite(state, { inline: true, preview: true, language: editLang, imageMap: previewImages(), icon: previewIconNow() });
    var y = readPreviewScroll();
    if (y > 0) previewScrollAt = y;
    pendingScroll = previewScrollAt;
    lastPreviewHtml = site.html;
    /* The frame is same-origin, so the page is written straight into it: one write per edit and no
       round trip. It is only written into once the frame has a real address of its own, because a page
       written into about:blank keeps that address and a video player will not run there. Until then the
       page waits, and the frame asks for it when it is ready (see the message listener below). */
    if (!previewFrameReady()) return;
    var frameDoc = null;
    try { frameDoc = els.preview.contentDocument; } catch (err) { frameDoc = null; }
    if (!frameDoc || !frameDoc.documentElement) return;
    try {
      frameDoc.open(); frameDoc.write(lastPreviewHtml); frameDoc.close(); applyFoldState(frameDoc); return;
    } catch (err) { /* a local file cannot be written across frames: ask the frame to take it */ }
    try { els.preview.contentWindow.postMessage({ pvHtml: lastPreviewHtml }, location.origin); } catch (err2) {}
  }

  /* a real address, not about:blank and not about:srcdoc: a player needs one to run on */
  function previewFrameReady() {
    try {
      return /^(https?|file):/i.test(String(els.preview.contentWindow.location.href || ''));
    } catch (err) { return false; }
  }

  /* the preview asks for the page when it is ready, which covers the first paint and every reload */
  window.addEventListener('message', function (e) {
    if (e.origin !== location.origin) return;
    if (!e.data || !e.data.pvAsk || !lastPreviewHtml) return;
    var frameWin = null;
    try { frameWin = els.preview && els.preview.contentWindow; } catch (err) { frameWin = null; }
    if (!frameWin || e.source !== frameWin) return;
    try { frameWin.postMessage({ pvHtml: lastPreviewHtml }, location.origin); } catch (err) {}
  });

  function schedulePreview() {
    if (suppressPreview) return;
    clearTimeout(previewTimer);
    previewTimer = setTimeout(renderPreview, 140);
  }

  /* the number box shows the size the block designs the text at, so he can see where he starts */
  function fillDesignedSizes() {
    var doc;
    try { doc = els.preview.contentDocument; } catch (e) { return; }
    if (!doc) return;
    Array.prototype.forEach.call(els.form.querySelectorAll('input[data-type-field="size"]'), function (inp) {
      if (inp.value) return;
      var key = Number(inp.dataset.typeSi) + '.' + sizeKey(inp.dataset.typeIi, inp.dataset.typeK);
      var el = doc.querySelector('[data-t="' + key + '"]');
      if (!el) return;
      var px = parseFloat(getComputedStyle(el).fontSize);
      if (isFinite(px) && px > 0) inp.placeholder = String(Math.round(px));
    });
  }

  function syncActionButtonStyles() {
    els.form.querySelectorAll('[data-action-style-note]').forEach(function (note) {
      var wrap = note.closest('[data-button-look]'), select = wrap && wrap.querySelector('[data-button-choice]');
      if (!select) return;
      var section = state.sections[Number(select.dataset.si)];
      var row = section && (section.items || [])[Number(select.dataset.buttonChoice.slice(5))];
      if (!row) return;
      var reason = CS.actionDisabledReason(section,row);
      note.hidden = !reason;
      if (note.textContent !== reason) note.textContent = reason;
      select.hidden = !!reason;
      var lab = wrap.querySelector('label');
      if (lab) lab.hidden = !!reason;
    });
  }

  function syncMenuWarnings() {
    var doc;
    try { doc = els.preview.contentDocument; } catch (e) { return; }
    if (!doc) return;
    var notes = {};
    doc.querySelectorAll('.site-bar__nav [data-menu-target][data-t]').forEach(function (el) {
      notes[el.getAttribute('data-t').replace(/\.label$/, '')] = el.getAttribute('data-menu-target');
    });
    els.form.querySelectorAll('[data-menu-warning]').forEach(function (el) {
      var target = notes[el.dataset.menuWarning];
      el.hidden = !target;
      el.textContent = target ? 'No section with ' + target + ' is visible. Choose another destination or restore that section. This link will not publish yet.' : '';
    });
  }

  els.preview.addEventListener('load', function () {
    fillDesignedSizes();
    syncMenuWarnings();
    syncActionButtonStyles();
    restorePreviewScroll(pendingScroll);
    pendingScroll = null;
    wirePreview();
    try {
      var pwin = els.preview.contentWindow;
      if (pwin && !pwin.__ceScrollWired) {
        pwin.__ceScrollWired = 1;
        pwin.addEventListener('scroll', function () { previewScrollAt = pwin.scrollY || 0; }, { passive: true });
      }
      if ((pwin.scrollY || 0) > 0) previewScrollAt = pwin.scrollY;
    } catch (e) { /* cross-origin, skip */ }
    try {
      var pdoc = els.preview.contentDocument;
      if (pdoc && pdoc.documentElement) wireProjectDrop(pdoc.documentElement, 'ce-file-over');
    } catch (e) { /* cross-origin, skip */ }
  });

  /* ---------------- editing inside the preview ----------------
     The preview is a real copy of the campaign page, so everything on it can be
     worked on in place: drag a section or a card, click any text and type, click
     a picture to swap it. Every edit writes the same state the panel writes. */

  var PREVIEW_CSS = [
    /* the preview shows the page at its real width, so the frame's own scrollbar must not
       eat 20px of it and push the layout sideways; the page still scrolls vertically */
    'html{scrollbar-width:none;-ms-overflow-style:none}',
    'html::-webkit-scrollbar,body::-webkit-scrollbar{width:0;height:0}',
    /* clip sideways overflow at the viewport only. On the body it would make the body the scroll
       container, and a sticky bar inside it would scroll away instead of holding: the preview would
       then disagree with the published page, which is the one thing the preview must not do. */
    'html{overflow-x:hidden}',
    'section[data-ce]{position:relative}',
    /* a block with nothing in it yet still stands on the page in the editor */
    '.ce-empty>.wrap{padding-block:2.2rem}',
    '.ce-empty__note{margin:0;padding:1.4rem 1.2rem;border:1.5px dashed rgba(46,74,121,.45);border-radius:10px;' +
      'font-size:.85rem;color:#6b6357;background:rgba(46,74,121,.03)}',
    'section.ce-mark{outline:2px solid rgba(46,74,121,.55);outline-offset:-2px}',
    'section[data-ce]:hover{box-shadow:inset 0 0 0 2px rgba(46,74,121,.20)}',
    '.ce-grip{position:absolute;left:6px;top:8px;z-index:50;width:24px;height:24px;padding:0;display:grid;place-items:center;border:1px solid rgba(46,74,121,.3);border-radius:7px;background:rgba(255,253,248,.9);color:#2e4a79;font:14px/1 ui-sans-serif,system-ui,sans-serif;cursor:grab;opacity:.25;transition:opacity .12s ease;box-shadow:0 1px 3px rgba(0,0,0,.1);touch-action:none}',
    'section[data-ce]:hover>.ce-grip,.ce-grip:focus-visible{opacity:1}',
    /* the section tools live in the right gutter, above and below each other, so they can never sit on the
       section's own words: the left gutter already holds the drag handle and two chips would run past a bar */
    '.ce-tools{position:absolute;right:2px;top:8px;z-index:50;display:flex;flex-direction:column;gap:4px;opacity:0;transition:opacity .12s ease}',
    'section[data-ce]:hover>.ce-tools{opacity:1}',
    '.ce-tools button{width:24px;height:24px;padding:0;display:grid;place-items:center;font:13px/1 ui-sans-serif,system-ui,sans-serif;border-radius:7px;border:1px solid rgba(46,74,121,.42);background:rgba(255,253,248,.97);color:#22364f;cursor:pointer;touch-action:manipulation}',
    '.ce-tools button:hover{background:#fff}',
    'li[data-ce-item]:not(.scards__item){position:relative}',
    /* a stage card sticks as it comes up, and the editor must not flatten that in the preview */
    '.ce-grip--item{left:8px;right:auto;top:-9px;width:20px;height:20px;font-size:11px;opacity:0}',
    'li[data-ce-item]:hover>.ce-grip--item{opacity:1}',
    /* a list whose words start where the handle sits gets its own gutter in the preview, so the handle
       never covers a letter. It is measured, not guessed per block, so a new list cannot be missed. */
    'li[data-ce-item].ce-gutter{padding-left:1.75rem}',
    'li[data-ce-item].ce-gutter>.ce-grip--item{left:0;top:50%;transform:translateY(-50%)}',
    /* A card or a tile is a whole box: padding it moves its words away from the section heading
       above it, so the handle moves out of the way instead of the content. */
    '.cards__grid>li[data-ce-item].ce-gutter{padding-left:0}',
    '.cards__grid>li[data-ce-item].ce-gutter>.ce-grip--item{left:auto;right:4px;top:-9px;transform:none}',
    '.stake__cards>li[data-ce-item].ce-gutter{padding-left:0}',
    '.stake__cards>li[data-ce-item].ce-gutter>.ce-grip--item{left:auto;right:4px;top:-9px;transform:none}',
    '.stages__grid>li[data-ce-item].ce-gutter{padding-left:0}',
    '.stages__grid>li[data-ce-item].ce-gutter>.ce-grip--item{left:auto;right:4px;top:-9px;transform:none}',
    '.voices__list>li[data-ce-item].ce-gutter{padding-left:0}',
    '.voices__list>li[data-ce-item].ce-gutter>.ce-grip--item{left:auto;right:4px;top:-9px;transform:none}',
    /* the voices list stacks in columns, so a card with nothing in it yet has no height of its own.
       In the preview it keeps a marked box, so a card that was just added can be seen and dragged. */
    '.voices__list>.vcard--blank{min-height:12rem;border:1.5px dashed rgba(46,74,121,.45);border-radius:10px;background:rgba(46,74,121,.03)}',
    '.history__grid>li[data-ce-item].ce-gutter{padding-left:0}',
    '.history__grid>li[data-ce-item].ce-gutter>.ce-grip--item{left:auto;right:4px;top:-9px;transform:none}',
    '.figures__cells>li[data-ce-item].ce-gutter{padding-left:0}',
    '.figures__cells>li[data-ce-item].ce-gutter>.ce-grip--item{left:auto;right:4px;top:-9px;transform:none}',
    /* every figure layout gets the same left gutter, so the item handle never sits on the number */
    'li[data-ce-item][class*="figures__"]{padding-left:1.7rem}',
    'li[data-ce-item][class*="figures__"]>.ce-grip--item{left:0;top:50%;transform:translateY(-50%)}',
    '.ce-drop{position:absolute;height:3px;background:#2e4a79;border-radius:2px;z-index:60;pointer-events:none}',
    'html.ce-file-over{box-shadow:inset 0 0 0 3px rgba(46,74,121,.55)}',
    '[data-t]{cursor:text}',
    /* editing a line must look like the page, with a caret in it: no box, no underline, no shift.
       The page's own margin and padding are left alone: zeroing them pulled the words up the
       moment a block was clicked, which is the jump he saw when a section opened for editing. */
    '[contenteditable]{outline:none!important;box-shadow:none!important;text-decoration:none!important;border-radius:0!important;background:transparent!important;caret-color:#2e4a79}',
    'img[data-ce-img]{cursor:pointer}',
    'img[data-ce-img]:hover{outline:3px solid rgba(46,74,121,.45);outline-offset:-3px}',
    '.ce-bar{position:fixed;left:50%;bottom:12px;transform:translateX(-50%);z-index:70;display:flex;gap:4px;padding:4px;border-radius:9px;background:#fffdf8;border:1px solid #cfc5b2;box-shadow:0 10px 26px -12px rgba(0,0,0,.45);font:13px/1.1 ui-sans-serif,system-ui,sans-serif}',
    /* the editing state used to add bottom padding to the page, which reflowed it and made the
       words jump under the pointer; the bar floats over the page instead */
    'body.ce-editing{padding-bottom:0}',
    '.ce-bar button{font:inherit;padding:6px 9px;border-radius:6px;border:1px solid #cfc5b2;background:#fff;color:#221e19;cursor:pointer;white-space:nowrap}',
    '.ce-bar button:hover{background:#faf6ee}',
    '.ce-bar__mark{min-width:28px;text-align:center}',
    '.ce-bar__mark[aria-pressed="true"]{background:#2e4a79;border-color:#2e4a79;color:#fff}',
    '.ce-bar .ce-bar__danger{color:#a3281c}',
    '.ce-note{position:fixed;left:50%;transform:translateX(-50%);bottom:14px;z-index:70;background:#221e19;color:#fff;font:12px/1.4 ui-sans-serif,system-ui,sans-serif;padding:7px 11px;border-radius:7px;opacity:0;transition:opacity .2s ease;pointer-events:none;max-width:80%}',
    '.ce-note.is-on{opacity:1}',
    '@media (hover:none){.ce-grip{opacity:.6}.ce-grip--item{opacity:.7}.ce-tools{opacity:.85}}',
    /* on a phone the preview gutter is 20px wide, so the handle tucks into the corner rather than over the logo */
    '@media (max-width:640px){.ce-tools{display:none}.ce-grip{opacity:.5;left:0;top:6px;width:18px;height:18px;font-size:11px}}',
    /* the editor's empty frame for a banner with no picture yet: kept with the editor's own
       styles, so it is never part of a published page or of its stylesheet */
    '.banner__slot{display:block;width:100%;min-height:140px;border:1px dashed rgba(46,74,121,.45);border-radius:6px;background:rgba(46,74,121,.04);color:#2e4a79;font:inherit;font-size:.95rem;cursor:pointer}',
    '.banner__slot:hover{background:rgba(46,74,121,.08)}'
  ].join('\n');

  /* On a phone the preview is the page itself: no drag handles or hover outlines under a thumb,
     and the inline editing bar sits above the editor's own bar instead of on top of it. This is
     added only when the editor is on a phone, so the preview at a desktop width keeps them. */
  var PHONE_PREVIEW_CSS = [
    '.ce-grip,.ce-tools{display:none!important}',
    'section[data-ce]:hover{box-shadow:none}',
    '.ce-bar{bottom:76px}'
  ].join('\n');

  function note(msg) {
    if (!PV.doc || !PV.doc.body) return;
    var n = PV.doc.querySelector('.ce-note');
    if (!n) { n = PV.doc.createElement('div'); n.className = 'ce-note'; PV.doc.body.appendChild(n); }
    n.textContent = msg;
    n.classList.add('is-on');
    clearTimeout(n._t);
    n._t = setTimeout(function () { n.classList.remove('is-on'); }, 2400);
  }

  function heroPhotosOf(section) {
    var list = [];
    if (section && Array.isArray(section.photos)) list = section.photos.filter(function (p) { return !!p; });
    if (!list.length && section && section.image) list = [section.image];
    return list;
  }

  function setHeroPhotos(section, list) {
    var clean = (list || []).filter(function (p) { return !!p; });
    section.photos = clean;
    section.image = clean[0] || '';
  }

  function handleHeroPhoto(input) {
    var si = Number(input.dataset.si);
    var which = input.dataset.heroPhoto;
    var file = input.files && input.files[0];
    input.value = '';
    if (!file) return;
    var section = state.sections[si];
    if (!section) return;
    readAndShrink(file, 3200).then(function (dataUrl) {
      if (!dataUrl) return;
      var list = heroPhotosOf(section);
      if (which === 'add') list.push(dataUrl);
      else list[Number(which)] = dataUrl;
      setHeroPhotos(section, list);
      afterStructureChange(which === 'add' ? 'Add a hero photo' : 'Change a hero photo');
      var n = list.length;
      if (n === 2) toast('Second photo added. The hero now slides, with dots and arrows.');
      else if (n > 2) toast(n + ' photos. The hero slides, with dots and arrows.');
    }).catch(function (err) {
      toast(err && err.message ? err.message : 'That picture could not be used.');
    });
  }

  function indexOfType(type) {
    for (var i = 0; i < state.sections.length; i++) if (state.sections[i].type === type) return i;
    return -1;
  }

  function slotForImageKey(key) {
    if (!key) return null;
    var i;
    if (key === 'hero') { i = indexOfType('hero'); return i < 0 ? null : { si: i, ii: null, k: 'photo:0' }; }
    var hm = /^hero-(\d+)$/.exec(key);
    if (hm) { i = indexOfType('hero'); return i < 0 ? null : { si: i, ii: null, k: 'photo:' + (Number(hm[1]) - 1) }; }
    if (key === 'toggle-before') { i = indexOfType('toggle'); return i < 0 ? null : { si: i, ii: null, k: 'beforeImage' }; }
    if (key === 'toggle-after') { i = indexOfType('toggle'); return i < 0 ? null : { si: i, ii: null, k: 'afterImage' }; }
    if (key === 'compare-before') { i = indexOfType('compare'); return i < 0 ? null : { si: i, ii: null, k: 'beforeImage' }; }
    if (key === 'compare-after') { i = indexOfType('compare'); return i < 0 ? null : { si: i, ii: null, k: 'afterImage' }; }
    if (key === 'banner') { i = indexOfType('banner'); return i < 0 ? null : { si: i, ii: null, k: 'image' }; }
    /* a banner's picture key carries its section's number, so the click finds that banner */
    var bm = /^banner-(\d+)$/.exec(key);
    if (bm) { i = Number(bm[1]); return state.sections[i] ? { si: i, ii: null, k: 'image' } : null; }
    /* the video poster belongs to the section, not to a row, so its key carries the section's number */
    var vm = /^video-(\d+)$/.exec(key);
    if (vm) { i = Number(vm[1]); return state.sections[i] ? { si: i, ii: null, k: 'poster' } : null; }
    if (key === 'dp') { i = indexOfType('dp'); return i < 0 ? null : { si: i, ii: null, k: 'photo' }; }
    /* every block that carries a picture per row: the stage, the testimonial, the card, the numbered
       item, the dated entry and the problem's own photograph */
    var m = /^(stage|voice|card|nlist|history|stake)-(\d+)$/.exec(key);
    if (!m) return null;
    var types = { stage: 'stages', voice: 'voices', card: 'cards', nlist: 'numbered', 'history': 'history', stake: 'stake' };
    var fields = { voice: 'photo' };
    i = indexOfType(types[m[1]]);
    if (i < 0) return null;
    var n = Number(m[2]) - 1;
    var item = (state.sections[i].items || [])[n];
    return item ? { si: i, ii: n, k: fields[m[1]] || 'image' } : null;
  }

  function applyImage(slot, dataUrl) {
    var sec = state.sections[slot.si];
    if (!sec) return;
    if (typeof slot.k === 'string' && slot.k.indexOf('photo:') === 0) {
      var idx = Number(slot.k.slice(6));
      var list = heroPhotosOf(sec);
      list[idx] = dataUrl;
      setHeroPhotos(sec, list);
      return;
    }
    if (slot.ii === null) sec[slot.k] = dataUrl;
    else {
      var item = (sec.items || [])[slot.ii];
      if (item) item[slot.k] = dataUrl;
    }
  }

  function syncPanelField(si, ii, k, text, translated) {
    var sel = '[data-si="' + si + '"][data-ii="' + ii + '"][data-k="' + k + '"]';
    var inp = els.form.querySelector(sel);
    if (!inp) return;
    if (inp.dataset.lang && !translated) return;
    var following = inp.closest('.field') && inp.closest('.field').querySelector('[data-follows-default]');
    if (translated && following) following.remove();
    if (document.activeElement !== inp) {
      if (inp.isContentEditable) inp.innerHTML = CS.rich(text);
      else inp.value = text;
    }
  }

  function updateSummary(si) {
    var li = els.sections.querySelector('li.sec[data-si="' + si + '"]');
    if (!li) return;
    var sum = li.querySelector('.sec__summary');
    if (sum && state.sections[si]) sum.textContent = sectionSummary(state.sections[si]);
  }

  /* reads a preview node back into the stored text: bold becomes ** and italic *,
     everything else is just its text, so the value never holds markup */
  function markersOf(node) {
    var out = '';
    Array.prototype.forEach.call(node.childNodes, function (c) {
      if (c.nodeType === 3) { out += c.nodeValue.replace(/\*/g, '\\*'); return; }
      if (c.nodeType !== 1) return;
      var tag = c.tagName;
      if (tag === 'BR') { out += '\n'; return; }
      if (tag === 'STRONG' || tag === 'B') { out += '**' + markersOf(c) + '**'; return; }
      if (tag === 'EM' || tag === 'I') { out += '*' + markersOf(c) + '*'; return; }
      out += markersOf(c);
    });
    return out;
  }

  function multiText(el) {
    var ps = el.querySelectorAll('p');
    if (ps.length) {
      return Array.prototype.map.call(ps, function (p) { return markersOf(p).replace(/\s+$/, ''); })
        .filter(function (t) { return t.length; }).join('\n\n');
    }
    return markersOf(el);
  }

  function writeFromPreview(el) {
    var key = el.getAttribute('data-t') || '';
    var m = /^(\d+)\.(.+)$/.exec(key);
    if (!m) return;
    var si = Number(m[1]);
    var rest = m[2];
    var section = state.sections[si];
    if (!section) return;
    var text = el.hasAttribute('data-t-multi') ? multiText(el) : markersOf(el);
    var itemMatch = /^(items|dates)\.(\d+)\.(.+)$/.exec(rest);
    if (editLang !== primaryLang()) {
      var spec = SCHEMA[section.type], list = itemMatch && listSpecFor(section,itemMatch[1]);
      var key = itemMatch ? itemMatch[3] : rest;
      var f = ((list ? list.fields : secFields(spec)) || []).find(function (f) { return f.k === key; });
      if (!f || !isTranslatable(f)) return;
      section.tr = section.tr || {};
      var set = section.tr[rest] || (section.tr[rest] = {});
      set[editLang] = text;
      syncPanelField(si, itemMatch ? itemMatch[2] : '', key, text, true);
      save(); markEdit('Edit translated text');
      return;
    }
    if (itemMatch) {
      var item = (section[itemMatch[1]] || [])[Number(itemMatch[2])];
      if (!item) return;
      item[itemMatch[3]] = text;
      syncPanelField(si, itemMatch[2], itemMatch[3], text);
    } else {
      section[rest] = text;
      syncPanelField(si, '', rest, text);
    }
    updateSummary(si);
    save();
    markEdit('Edit text');
  }

  /* ---- bold and italic in the preview ---- */

  /* only strong and em survive: b and i are mapped to them, every other element is
     unwrapped to its text, and every attribute is dropped, so a style or a script
     cannot arrive by typing, pasting or dropping something in */
  function normalizeRich(root) {
    if (!root) return;
    var doc = root.ownerDocument;
    Array.prototype.slice.call(root.querySelectorAll('*')).reverse().forEach(function (n) {
      if (!root.contains(n)) return;
      var tag = n.tagName;
      if (tag === 'BR') return;
      if (tag === 'B' || tag === 'I') {
        var rep = doc.createElement(tag === 'B' ? 'strong' : 'em');
        while (n.firstChild) rep.appendChild(n.firstChild);
        if (n.parentNode) n.parentNode.replaceChild(rep, n);
        return;
      }
      if (tag === 'STRONG' || tag === 'EM') {
        Array.prototype.slice.call(n.attributes).forEach(function (a) { n.removeAttribute(a.name); });
        return;
      }
      if (tag === 'A') {
        /* a link keeps its address and nothing else */
        var keepHref = n.getAttribute('href') || '';
        Array.prototype.slice.call(n.attributes).forEach(function (a) { n.removeAttribute(a.name); });
        if (keepHref) n.setAttribute('href', keepHref);
        return;
      }
      var parent = n.parentNode;
      if (!parent) return;
      while (n.firstChild) parent.insertBefore(n.firstChild, n);
      parent.removeChild(n);
    });
  }

  /* the zero-width space that lets a caret sit inside an empty bold run */
  function stripZwsp(el) {
    if (!el) return;
    Array.prototype.slice.call(el.querySelectorAll('strong,em')).forEach(function (m) {
      if (m.textContent.replace(/\u200b/g, '').length) {
        Array.prototype.slice.call(m.childNodes).forEach(function (c) {
          if (c.nodeType === 3) c.nodeValue = c.nodeValue.replace(/\u200b/g, '');
        });
      } else if (m.textContent.indexOf('\u200b') < 0) {
        if (m.parentNode) m.parentNode.removeChild(m);
      }
    });
  }

  function unwrapNode(node) {
    var parent = node.parentNode;
    if (!parent) return;
    while (node.firstChild) parent.insertBefore(node.firstChild, node);
    parent.removeChild(node);
  }

  function markAtSelection(el) {
    var sel = PV.win && PV.win.getSelection();
    if (!sel || !sel.rangeCount) return { range: null, strong: false, em: false };
    var range = sel.getRangeAt(0);
    if (!el.contains(range.commonAncestorContainer)) return { range: null, strong: false, em: false };
    var host = range.commonAncestorContainer;
    if (host.nodeType === 3) host = host.parentNode;
    var strong = !!(host.closest && host.closest('strong'));
    var em = !!(host.closest && host.closest('em'));
    return { range: range, strong: strong, em: em };
  }

  function updateBarState() {
    if (!PV.doc || !PV.edit) return;
    var state = markAtSelection(PV.edit);
    Array.prototype.forEach.call(PV.doc.querySelectorAll('.ce-bar [data-mark]'), function (b) {
      var on = b.getAttribute('data-mark') === 'strong' ? state.strong : state.em;
      b.setAttribute('aria-pressed', on ? 'true' : 'false');
    });
  }

  function applyMark(tag) {
    var el = PV.edit;
    if (!el || !PV.win) return;
    var at = markAtSelection(el);
    var range = at.range;
    if (!range) return;
    var doc = el.ownerDocument;
    var sel = PV.win.getSelection();
    var on = tag === 'strong' ? at.strong : at.em;
    if (on) {
      var host = range.commonAncestorContainer;
      if (host.nodeType === 3) host = host.parentNode;
      var run = host.closest ? host.closest(tag) : null;
      if (run && el.contains(run)) unwrapNode(run);
    } else if (range.collapsed) {
      var mark = doc.createElement(tag);
      mark.appendChild(doc.createTextNode('\u200b'));
      range.insertNode(mark);
      var r = doc.createRange();
      r.setStart(mark.firstChild, 1);
      r.collapse(true);
      sel.removeAllRanges();
      sel.addRange(r);
    } else {
      var wrap = doc.createElement(tag);
      try { wrap.appendChild(range.extractContents()); } catch (err) { return; }
      range.insertNode(wrap);
      var r2 = doc.createRange();
      r2.selectNodeContents(wrap);
      sel.removeAllRanges();
      sel.addRange(r2);
    }
    normalizeRich(el);
    stripZwsp(el);
    writeFromPreview(el);
    markEdit('Format text');
    updateBarState();
  }

  /* a paste is text and only text: the clipboard's HTML is never read */
  function insertPlain(text) {
    if (!text) return;
    var el = PV.edit;
    if (!el) return;
    var ok = false;
    try { ok = PV.doc.execCommand('insertText', false, text); } catch (err) { ok = false; }
    if (!ok) {
      var sel = PV.win.getSelection();
      if (sel && sel.rangeCount) {
        var range = sel.getRangeAt(0);
        range.deleteContents();
        var node = PV.doc.createTextNode(text);
        range.insertNode(node);
        range.setStartAfter(node);
        range.collapse(true);
        sel.removeAllRanges();
        sel.addRange(range);
      }
    }
    normalizeRich(el);
    writeFromPreview(el);
    markEdit('Paste text');
  }

  function ensureBar() {
    var bar = PV.doc.querySelector('.ce-bar');
    if (!bar) { bar = PV.doc.createElement('div'); bar.className = 'ce-bar'; PV.doc.body.appendChild(bar); }
    return bar;
  }

  function hideBar() {
    var bar = PV.doc && PV.doc.querySelector('.ce-bar');
    if (bar) bar.remove();
  }

  function barButton(bar, label, fn, danger) {
    var b = PV.doc.createElement('button');
    b.type = 'button';
    b.textContent = label;
    if (danger) b.className = 'ce-bar__danger';
    b.addEventListener('click', function (ev) { ev.preventDefault(); ev.stopPropagation(); fn(); });
    bar.appendChild(b);
    return b;
  }

  /* The bar sits at the bottom of the preview, so it never covers the headline or the
     field being edited. Instead the field is scrolled clear of it: the preview keeps a
     strip free at the bottom while a field is open, and if the caret or the field would
     land in that strip, the preview scrolls by exactly the overlap. */
  function positionBar(bar, el) {
    bar.style.top = '';
    bar.style.left = '';
    if (!el || !PV.win) return;
    var h = PV.win.innerHeight || 800;
    /* the bar's own height plus its margin and a little air */
    var gap = (bar.getBoundingClientRect().height || 48) + 24;
    var box = el.getBoundingClientRect();
    /* a field that fits on screen is cleared whole; a tall one is cleared to the caret */
    var bottom = box.height < h - gap - 24 ? box.bottom : box.top;
    try {
      var sel = PV.win.getSelection();
      if (sel && sel.rangeCount) {
        var probe = sel.getRangeAt(0).cloneRange();
        probe.collapse(false);
        var rect = probe.getBoundingClientRect();
        if (rect && (rect.top || rect.bottom)) bottom = Math.max(bottom, rect.bottom);
      }
    } catch (err) { /* keep the element's own edge */ }
    var over = bottom - (h - gap);
    if (over > 0) PV.win.scrollBy(0, Math.ceil(over) + 12);
  }

  function showEditBar(el) {
    var bar = ensureBar();
    bar.innerHTML = '';
    [['strong', 'B', 'Bold (Ctrl+B)'], ['em', 'I', 'Italic (Ctrl+I)']].forEach(function (m) {
      var b = barButton(bar, m[1], function () { applyMark(m[0]); });
      b.setAttribute('data-mark', m[0]);
      b.setAttribute('aria-pressed', 'false');
      b.setAttribute('aria-label', m[2]);
      b.setAttribute('title', m[2]);
      b.className = 'ce-bar__mark';
      b.style.fontWeight = m[0] === 'strong' ? '700' : '400';
      b.style.fontStyle = m[0] === 'em' ? 'italic' : 'normal';
      b.style.fontFamily = 'Georgia, serif';
    });
    barButton(bar, 'Done', function () { endInline(); });
    barButton(bar, 'Edit in panel', function () { var path = el.getAttribute('data-t'); endInline(); jumpToField(path, null, true); });
    positionBar(bar, el);
  }

  function showPhotoBar(img) {
    PV.img = img;
    PV.imgKey = img.getAttribute('data-ce-img');
    var bar = ensureBar();
    bar.innerHTML = '';
    barButton(bar, 'Replace photo', function () { pickPhoto(PV.imgKey); });
    barButton(bar, 'Remove', function () {
      var slot = slotForImageKey(PV.imgKey);
      if (!slot) { note('This picture is chosen in the panel.'); return; }
      applyImage(slot, '');
      hideBar();
      renderForm(); renderPreview(); save(); pushHistory('Remove picture');
      toast('Picture removed.');
    }, true);
    barButton(bar, 'Done', function () { hideBar(); });
    positionBar(bar, img);
  }

  var previewFileInput = document.createElement('input');
  previewFileInput.type = 'file';
  previewFileInput.accept = 'image/*';
  previewFileInput.hidden = true;
  document.body.appendChild(previewFileInput);
  previewFileInput.addEventListener('change', function () {
    var file = previewFileInput.files && previewFileInput.files[0];
    previewFileInput.value = '';
    if (!file || !PV.imgKey) return;
    var slot = slotForImageKey(PV.imgKey);
    if (!slot) { toast('This picture is chosen in the panel.'); return; }
    var key = PV.imgKey;
    var maxDim = key === 'hero' || key.indexOf('compare') === 0 ? 3200 : 2560;
    readAndShrink(file, maxDim).then(function (dataUrl) {
      if (!dataUrl) return;
      applyImage(slot, dataUrl);
      hideBar();
      renderForm(); renderPreview(); save(); pushHistory('Change picture');
      toast('Picture replaced. The download carries it too.');
    }).catch(function (err) {
      toast(err && err.message ? err.message : 'That picture could not be used.');
    });
  });

  function pickPhoto(key) {
    if (!key) return;
    PV.imgKey = key;
    previewFileInput.click();
  }

  function beginInline(el, range) {
    if (PV.edit === el) return;
    endInline(true);
    PV.edit = el;
    /* the real editing surface, so a bold run looks bold while it is being typed;
       normalizeRich and the paste handler keep it to strong and em only */
    el.setAttribute('contenteditable', 'true');
    suppressPreview = true;
    if (PV.doc.body) PV.doc.body.classList.add('ce-editing');
    try { el.focus({ preventScroll: true }); } catch (err) { el.focus(); }
    if (range) {
      try {
        var sel = PV.win.getSelection();
        sel.removeAllRanges();
        sel.addRange(range);
      } catch (err) { /* the caret stays where focus put it */ }
    }
    showEditBar(el);
  }

  function endInline(quiet) {
    var el = PV.edit;
    if (!el) return;
    PV.edit = null;
    if (PV.doc && PV.doc.body) PV.doc.body.classList.remove('ce-editing');
    try { el.removeAttribute('contenteditable'); } catch (e) { /* node may be gone */ }
    hideBar();
    suppressPreview = false;
    flushEdit();
    if (quiet) return;
    renderForm();
    renderPreview();
  }

  /* the preview scrolls to the block being edited and marks it for a moment, so the two sides
     always show the same place */
  function markInPreview(si) {
    try {
      var doc = els.preview.contentDocument, win = els.preview.contentWindow;
      if (!doc || !win) return;
      var sec = doc.querySelector('section[data-ce="' + si + '"]');
      if (!sec) return;
      var top = sec.getBoundingClientRect().top + win.scrollY - 24;
      win.scrollTo({ top: Math.max(0, top), behavior: 'smooth' });
      Array.prototype.forEach.call(doc.querySelectorAll('section.ce-mark'), function (el) { el.classList.remove('ce-mark'); });
      sec.classList.add('ce-mark');
      clearTimeout(PV.markTimer);
      PV.markTimer = setTimeout(function () { sec.classList.remove('ce-mark'); }, 1400);
    } catch (e) { /* the preview may not be ready yet */ }
  }

  /* the list keeps one block open at a time: opening a block closes the one that was open, so the
     list stays short and the block he is working on is always the one in front of him */
  function closeOtherSections(si) {
    state.sections.forEach(function (other, i) {
      if (i === si || !other) return;
      collapsed.add(other);
      var row = els.sections.querySelector('li.sec[data-si="' + i + '"]');
      var b = document.getElementById('sec-body-' + i);
      var tg = row && row.querySelector('.sec__toggle');
      if (tg) tg.setAttribute('aria-expanded', 'false');
      if (b) b.hidden = true;
    });
  }

  function openPanelSection(si) {
    var li = els.sections.querySelector('li.sec[data-si="' + si + '"]');
    if (!li) return null;
    var sec = state.sections[si];
    if (sec && collapsed.has(sec)) {
      collapsed.delete(sec);
      var toggle = li.querySelector('.sec__toggle');
      var body = document.getElementById('sec-body-' + si);
      if (toggle) toggle.setAttribute('aria-expanded', 'true');
      if (body) body.hidden = false;
    }
    closeOtherSections(si);
    if (phPhone()) phOpenSection(si);
    return li;
  }

  var panelMarkTimer;
  function markPanelField(el) {
    els.form.querySelectorAll('.field.is-preview-target').forEach(function (f) { f.classList.remove('is-preview-target'); });
    el.classList.add('is-preview-target');
    clearTimeout(panelMarkTimer);
    panelMarkTimer = setTimeout(function () { el.classList.remove('is-preview-target'); }, 2500);
    var panel = panelScroller();
    if (!panel) return;
    var r = el.getBoundingClientRect(), p = panel.getBoundingClientRect();
    panel.scrollTo({top: panel.scrollTop + r.top - p.top - Math.max(18, (panel.clientHeight - r.height) / 2), behavior: 'instant'});
  }

  function lineRange(value, nth, skipBlank) {
    var start = 0, count = 0;
    var lines = String(value || '').split('\n');
    for (var n = 0; n < lines.length; n++) {
      var line = lines[n];
      if ((!skipBlank || line.trim()) && count++ === nth) return [start, start + line.length];
      start += line.length + 1;
    }
    return null;
  }

  function paragraphRange(value, hint) {
    var src = String(value || ''), parts = /[^\s][\s\S]*?(?=\n[ \t]*\n|$)/g, m;
    for (var n = 0; (m = parts.exec(src)); n++) if (n === hint.paragraph) {
      var local = lineRange(m[0], hint.line || 0, false);
      return local ? [m.index + local[0], m.index + local[1]] : [m.index, m.index + m[0].length];
    }
    return null;
  }

  function jumpToField(path, rangeHint, focus) {
    var m = /^(\d+)\.(?:(items|dates)\.(\d+)\.)?([a-zA-Z][\w-]*)(?:\.(\d+))?$/.exec(path || '');
    if (!m) return false;
    var li = openPanelSection(Number(m[1]));
    if (!li) return false;
    var tag = '[data-si="' + m[1] + '"][data-ii="' + (m[3] || '') + '"][data-k="' + m[4] + '"]';
    var control = li.querySelector(tag);
    if (!control && m[4] === 'channels') control = li.querySelector('[data-ch]');
    if (!control) return false;
    var field = control.closest('.field');
    if (!field) return false;
    markPanelField(field);
    if (focus) control.focus({preventScroll:true});
    if (control.tagName === 'TEXTAREA' && (m[5] !== undefined || rangeHint != null)) {
      var selected = m[5] !== undefined ? lineRange(control.value, Number(m[5]), true) : paragraphRange(control.value, rangeHint);
      if (selected) {
        control.focus({preventScroll:true});
        control.setSelectionRange(selected[0], selected[1]);
        var lineHeight = parseFloat(getComputedStyle(control).lineHeight) || 24;
        control.scrollTop = Math.max(0, (control.value.slice(0, selected[0]).split('\n').length - 2) * lineHeight);
      }
    }
    return true;
  }

  /* the first control in a block, so adding one puts the hand where the writing starts */
  function focusFirstField(si) {
    var li = els.sections.querySelector('li.sec[data-si="' + si + '"]');
    if (!li) return;
    var all = li.querySelectorAll('input.input, textarea, [contenteditable="true"]');
    for (var i = 0; i < all.length; i++) {
      var el = all[i];
      /* the paste box and folded cards sit in the row but are not on screen: a hidden box cannot
         take the caret */
      if (el.closest('[hidden]')) continue;
      if (!el.getClientRects().length) continue;
      try { el.focus({ preventScroll: true }); } catch (e) { try { el.focus(); } catch (err) {} }
      return;
    }
  }

  function jumpToPanel(si) {
    var li = openPanelSection(si);
    if (!li) return;
    li.scrollIntoView({ block: 'start', behavior: 'smooth' });
    markInPreview(si);
  }

  function beginPreviewDrag(e, grip, doc, win) {
    e.preventDefault();
    e.stopPropagation();
    var isItem = grip.classList.contains('ce-grip--item');
    var host = isItem ? grip.closest('li[data-ce-item]') : grip.closest('section[data-ce]');
    if (!host) return;
    var fromSec = Number(isItem ? host.dataset.ceSec : host.dataset.ce);
    var fromItem = isItem ? Number(host.dataset.ceItem) : null;
    var listParent = isItem ? host.parentElement : doc.querySelector('main');
    var startY = e.clientY;
    var started = false;
    var target = null;
    var line = doc.createElement('div');
    line.className = 'ce-drop';
    line.style.display = 'none';
    doc.body.appendChild(line);

    function rows() {
      if (isItem) {
        return Array.prototype.filter.call(listParent.children, function (n) { return n.tagName === 'LI'; });
      }
      return Array.prototype.slice.call(doc.querySelectorAll('main > section[data-ce]'));
    }

    function onMove(ev) {
      if (!started) {
        if (Math.abs(ev.clientY - startY) < 5) return;
        started = true;
        host.style.opacity = '.45';
      }
      var list = rows();
      var hit = dropTargetFromPoint(ev.clientX, ev.clientY, list);
      target = hit ? { el: hit.node, after: hit.after } : null;
      if (!target) { line.style.display = 'none'; return; }
      var box = target.el.getBoundingClientRect();
      var across = dropAxis(list) === 'x';
      line.style.display = 'block';
      if (across) {
        var lx = (target.after ? box.right : box.left) + (win.scrollX || 0);
        line.style.top = Math.max(0, box.top + (win.scrollY || 0)) + 'px';
        line.style.left = Math.max(0, lx - 1.5) + 'px';
        line.style.width = '3px';
        line.style.height = box.height + 'px';
      } else {
        var ly = (target.after ? box.bottom : box.top) + (win.scrollY || 0);
        line.style.top = Math.max(0, ly - 1.5) + 'px';
        line.style.left = Math.max(0, box.left) + 'px';
        line.style.width = Math.min(doc.documentElement.clientWidth, box.width) + 'px';
        line.style.height = '3px';
      }
      var vh = win.innerHeight || 700;
      if (ev.clientY < 60) win.scrollBy(0, -18);
      else if (ev.clientY > vh - 60) win.scrollBy(0, 18);
    }

    function cleanup() {
      try { line.remove(); } catch (err) { /* gone with the frame */ }
      host.style.opacity = '';
      if (doc.body) doc.body.style.userSelect = '';
      win.removeEventListener('pointermove', onMove);
      win.removeEventListener('pointerup', onUp);
      win.removeEventListener('pointercancel', onCancel);
    }

    function onUp() {
      cleanup();
      if (!started || !target) return;
      var to = Number(isItem ? target.el.dataset.ceItem : target.el.dataset.ce);
      var after = target.after ? 1 : 0;
      if (isItem) moveItem(fromSec, fromItem, to + after, 'Reorder items');
      else moveSection(fromSec, to + after, 'Move section');
    }
    function onCancel() { cleanup(); }

    doc.body.style.userSelect = 'none';
    win.addEventListener('pointermove', onMove);
    win.addEventListener('pointerup', onUp);
    win.addEventListener('pointercancel', onCancel);
  }

  function bindPreviewEvents(doc, win) {
    /* A link or a button inside a section never navigates and never runs the page's own handler:
       the click selects that section and opens its editor, so the link or the button can be changed
       or removed. Capture phase, so the page's own script never sees the click at all. */
    doc.addEventListener('click', function (e) {
      var t = e.target;
      if (!t || !t.closest) return;
      if (t.closest('.ce-bar, .ce-grip, .ce-tools, .ce-note')) return;
      /* controls that change what the page shows, rather than where it goes, keep working: the
         stage tabs, the deck's Next, the toggle, the voice switch, a details summary, the header's
         language menu */
      if (t.closest('[data-scards-next], .stage-tab, [data-toggle], .voice-nav, summary, .locale-switch, [data-ce-jump], [data-ce-photo], a[data-video]')) return;
      /* actions that do their work on the page, with nothing to navigate to, keep working: the DP
         download and the copy-link button */
      if (t.closest('.dp__dl, [data-copy]')) return;
      var hit = t.closest('a[href], button.share__btn, [role="button"][href]');
      if (!hit) return;
      var sec = hit.closest('section[data-ce]');
      if (!sec) return;
      e.preventDefault();
      e.stopPropagation();
      var si = Number(sec.getAttribute('data-ce'));
      if (isFinite(si)) openPanelSection(si);
    }, true);

    doc.addEventListener('pointerdown', function (e) {
      var grip = e.target.closest ? e.target.closest('.ce-grip') : null;
      if (grip) beginPreviewDrag(e, grip, doc, win);
    }, true);

    doc.addEventListener('click', function (e) {
      /* a control that has already done its own work on the page keeps the click: a video's play
         button starts the player in place, and the preview must not also walk off to YouTube */
      if (e.defaultPrevented) return;
      var t = e.target;
      /* the chevron end of a folded heading folds and unfolds it here as it does on the page, and the
         state is kept. The heading's own words are left to the field jump below. */
      var foldSum = t && t.closest ? t.closest('details.fold>summary') : null;
      if (foldSum && !t.closest('[data-t]')) {
        e.preventDefault();
        var foldDet = foldSum.parentNode;
        foldDet.open = !foldDet.open;
        foldState()[foldKey(foldDet)] = foldDet.open;
        return;
      }
      /* the language menu is the campaign's own control, not a link into the section's settings: the
         summary opens it, and a language there switches the page being edited */
      if (t && t.closest && t.closest('.locale-switch')) {
        var langPick = t.closest('[data-ce-lang]');
        if (langPick) { e.preventDefault(); setEditLanguage(langPick.getAttribute('data-ce-lang')); }
        return;
      }
      var foot = t.closest ? t.closest('.page-foot') : null;
      if (foot) { e.preventDefault(); openFooterSetting(); return; }
      var langGo = t.closest && t.closest('[data-ce-lang]');
      if (langGo) { e.preventDefault(); setEditLanguage(langGo.dataset.ceLang); return; }
      var link = t.closest ? t.closest('a[href]') : null;
      if (link) { e.preventDefault(); note('Links are not followed in the preview. Use the live page to test them.'); }
      var photoBtn = t.closest ? t.closest('[data-ce-photo]') : null;
      if (photoBtn) { e.preventDefault(); pickPhoto(photoBtn.getAttribute('data-ce-photo')); return; }
      var jump = t.closest ? t.closest('[data-ce-jump]') : null;
      if (jump) { e.preventDefault(); jumpToPanel(Number(jump.getAttribute('data-ce-jump'))); return; }
      if (t.closest && t.closest('.ce-bar')) return;
      var img = t.closest ? t.closest('img[data-ce-img]') : null;
      if (img) {
        e.preventDefault();
        var owner = img.closest('section[data-ce]');
        var imageKey = img.getAttribute('data-ce-img');
        var slot = slotForImageKey(imageKey);
        if (!slot && owner && /^banner$/.test(imageKey)) slot = {si:Number(owner.dataset.ce),ii:null,k:'image'};
        if (!slot && owner && /^stake-\d+$/.test(imageKey)) slot = {si:Number(owner.dataset.ce),ii:Number(imageKey.slice(6))-1,k:'image'};
        if (slot && owner) {
          endInline(true);
          var li = openPanelSection(Number(owner.dataset.ce));
          var findCtl = function () {
            return li && (slot.k.indexOf('photo:') === 0
              ? li.querySelector('input[data-hero-photo="' + slot.k.slice(6) + '"]')
              : li.querySelector('input[data-img][data-ii="' + (slot.ii == null ? '' : slot.ii) + '"][data-k="' + slot.k + '"]'));
          };
          var ctl = findCtl();
          /* a row is folded by default, so its picture field is not on the page until the row opens:
             open that row, then take him to the field */
          if (!ctl && slot.ii != null) {
            var foldBtn = li && li.querySelector('.item[data-ii="' + slot.ii + '"] .item__fold');
            if (!foldBtn && li) { var rows = li.querySelectorAll('.item__fold'); foldBtn = rows[slot.ii] || null; }
            if (foldBtn) { foldBtn.click(); ctl = findCtl(); }
          }
          if (ctl && ctl.closest('.field')) markPanelField(ctl.closest('.field'));
        }
        if (window.innerWidth > 900) showPhotoBar(img);
        return;
      }
      var inlineField = t.closest ? t.closest('[data-t]') : null;
      var fieldHost = t.closest ? t.closest('[data-ce-field]') : null;
      var container = t.closest && t.closest('a.card, .card, .vcard__hit');
      if (!inlineField && !fieldHost && container) fieldHost = container.querySelector('[data-t]');
      var path = (inlineField && inlineField.getAttribute('data-t')) ||
        (fieldHost && (fieldHost.getAttribute('data-ce-field') || fieldHost.getAttribute('data-t')));
      if (path) {
        if (inlineField && inlineField.closest('summary')) e.preventDefault();
        /* Some visible text is one line of a shared text field. Select that line rather than editing
           a derived string in the preview, which would otherwise write under a key the page never reads. */
        var multi = inlineField && inlineField.hasAttribute('data-t-multi');
        var paragraph = multi && t.closest('p');
        var nth = paragraph ? Array.prototype.indexOf.call(inlineField.querySelectorAll('p'), paragraph) : -1;
        var line = 0, caret = paragraph && doc.caretRangeFromPoint && doc.caretRangeFromPoint(e.clientX,e.clientY);
        if (caret && paragraph.contains(caret.startContainer)) {
          var before = doc.createRange();
          before.selectNodeContents(paragraph);
          before.setEnd(caret.startContainer,caret.startOffset);
          line = before.cloneContents().querySelectorAll('br').length;
        }
        var toPanelOnly = !inlineField || window.innerWidth <= 900 || /\.steps\.\d+$/.test(path) || multi;
        if (toPanelOnly) endInline(true);
        var found = jumpToField(path, nth >= 0 ? {paragraph:nth,line:line} : null, toPanelOnly);
        if (found && !toPanelOnly) {
          var range = doc.caretRangeFromPoint ? doc.caretRangeFromPoint(e.clientX, e.clientY) : null;
          beginInline(inlineField, range);
        }
        if (found) return;
      }
      /* a click on anything else in a block still lands him on that block: the section opens in
         the panel and the panel is brought to it, so nothing in the preview is a dead click */
      var anySec = t.closest ? t.closest('section[data-ce]') : null;
      if (anySec) {
        e.preventDefault();
        endInline(true);
        jumpToPanel(Number(anySec.getAttribute('data-ce')));
        return;
      }
      endInline();
      hideBar();
    }, true);

    doc.addEventListener('input', function () {
      if (!PV.edit) return;
      normalizeRich(PV.edit);
      stripZwsp(PV.edit);
      writeFromPreview(PV.edit);
      updateBarState();
    }, true);

    doc.addEventListener('paste', function (e) {
      if (!PV.edit) return;
      var t = e.target;
      if (!t || !PV.edit.contains(t)) return;
      e.preventDefault();
      var text = '';
      try { text = (e.clipboardData || PV.win.clipboardData).getData('text/plain') || ''; } catch (err) { text = ''; }
      insertPlain(text);
    }, true);

    doc.addEventListener('selectionchange', function () {
      if (PV.edit) updateBarState();
    });

    /* the keyboard opening shrinks the preview: keep the field clear of the bar */
    win.addEventListener('resize', function () {
      if (!PV.edit) return;
      var bar = doc.querySelector('.ce-bar');
      if (bar) positionBar(bar, PV.edit);
    });

    doc.addEventListener('focusout', function () {
      setTimeout(function () {
        if (!PV.edit || !PV.doc) return;
        var active = PV.doc.activeElement;
        if (active && PV.edit.contains(active)) return;
        if (active && active.closest && active.closest('.ce-bar')) return;
        endInline();
      }, 0);
    }, true);

    doc.addEventListener('keydown', function (e) {
      if (e.key === 'Escape' && PV.edit) { e.preventDefault(); endInline(); return; }
      var mod = e.metaKey || e.ctrlKey;
      if (!mod) return;
      var k = e.key.toLowerCase();
      if (k === 'z' && !e.shiftKey) { e.preventDefault(); endInline(true); undo(); }
      else if ((k === 'z' && e.shiftKey) || k === 'y') { e.preventDefault(); endInline(true); redo(); }
      else if (k === 'b' && PV.edit) { e.preventDefault(); applyMark('strong'); }
      else if (k === 'i' && PV.edit) { e.preventDefault(); applyMark('em'); }
    }, true);
  }

  function wirePreview() {
    var doc = null, win = null;
    try { win = els.preview.contentWindow; doc = els.preview.contentDocument; } catch (e) { return; }
    if (!doc || !doc.body) return;
    PV.doc = doc; PV.win = win; PV.edit = null; PV.img = null;
    var style = doc.getElementById('ce-style');
    if (!style) { style = doc.createElement('style'); style.id = 'ce-style'; doc.head.appendChild(style); }
    style.textContent = PREVIEW_CSS + (phPhone() ? '\n' + PHONE_PREVIEW_CSS : '');

    /* remember where he leaves each fold, and put it back the way he left it */
    Array.prototype.forEach.call(doc.querySelectorAll('details.fold'), function (det) {
      if (det.__ceFold) return;
      det.__ceFold = 1;
      det.addEventListener('toggle', function () { foldState()[foldKey(det)] = det.open; });
    });
    applyFoldState(doc);

    var main = doc.querySelector('main');
    if (!main) return;

    Array.prototype.forEach.call(main.querySelectorAll('section[data-ce]'), function (sec) {
      if (!sec.querySelector('.ce-grip')) {
        var g = doc.createElement('button');
        g.type = 'button';
        g.className = 'ce-grip';
        g.textContent = '\u28ff';
        g.title = 'Drag to reorder this section';
        g.setAttribute('aria-label', 'Drag to reorder this section');
        sec.insertBefore(g, sec.firstChild);
      }
      if (!sec.querySelector('.ce-tools')) {
        var tools = doc.createElement('div');
        tools.className = 'ce-tools';
        var si = Number(sec.dataset.ce);
        var type = (state.sections[si] || {}).type;
        /* the corner picture button is for a picture that is there: an empty block does not
           advertise the gap */
        var secData = state.sections[si] || {};
        var hasPicture = type === 'hero'
          ? !!(heroPhotosOf(secData)[0] || secData.coverPhoto)
          : (type === 'compare' ? !!(secData.beforeImage || secData.afterImage) : false);
        if ((type === 'hero' || type === 'compare') && hasPicture) {
          var pb = doc.createElement('button');
          pb.type = 'button';
          pb.setAttribute('data-ce-photo', type === 'hero' ? 'hero' : 'compare-before');
          pb.textContent = '\u25a4';
          pb.title = 'Change the picture';
          pb.setAttribute('aria-label', 'Change the picture');
          tools.appendChild(pb);
        }
        var jb = doc.createElement('button');
        jb.type = 'button';
        jb.setAttribute('data-ce-jump', String(si));
        jb.textContent = '\u270e';
        jb.title = 'Edit this section in the panel';
        jb.setAttribute('aria-label', 'Edit this section in the panel');
        tools.appendChild(jb);
        sec.appendChild(tools);
      }
    });

    /* clicking a section in the preview selects that block in the panel, and the click does not
       become an edit: links, buttons, pictures and the section's own handles keep their own jobs */
    if (PV.clickDoc !== doc) {
      PV.clickDoc = doc;
      doc.addEventListener('click', function (e) {
        if (e.defaultPrevented) return;
        var t = e.target;
        if (!t || !t.closest) return;
        var link = t.closest('a[href]');
        if (link) {
          /* a link in the preview must not walk the frame off the campaign: an outside address opens
             in its own tab, and a page of the site says where it lives */
          e.preventDefault();
          var href = String(link.getAttribute('href') || '');
          if (/^(https?:|mailto:|tel:)/i.test(href)) { try { win.open(href, '_blank', 'noopener'); } catch (err) { } }
          else if (href && href.charAt(0) !== '#') toast('That page opens on the published site.');
          return;
        }
        if (t.closest('.locale-switch,a,button,input,textarea,select,label,summary,img,[data-ce-jump],[data-ce-photo],[data-t],[data-ce-field],.card,.vcard__hit,.ce-grip,.ce-tools')) return;
        var sec = t.closest('section[data-ce]');
        if (!sec) return;
        e.preventDefault();
        jumpToPanel(Number(sec.dataset.ce));
      });
    }

    Array.prototype.forEach.call(doc.querySelectorAll('li'), function (li) {
      if (li.dataset.ceItem) return;
      var tagged = li.querySelector('[data-t]');
      if (!tagged) return;
      var m = /^(\d+)\.items\.(\d+)\./.exec(tagged.getAttribute('data-t') || '');
      if (!m) return;
      li.dataset.ceSec = m[1];
      li.dataset.ceItem = m[2];
      var g = doc.createElement('button');
      g.type = 'button';
      g.className = 'ce-grip ce-grip--item';
      g.textContent = '\u28ff';
      g.title = 'Drag to reorder';
      g.setAttribute('aria-label', 'Drag to reorder this item');
      li.insertBefore(g, li.firstChild);
    });

    /* give a handle room wherever it would sit on the item's first words */
    function gutterItemGrips() {
      Array.prototype.forEach.call(doc.querySelectorAll('li[data-ce-item]'), function (li) {
        var g = li.querySelector('.ce-grip--item');
        if (!g) return;
        /* measured from the plain layout every time, so the gutter follows the width and never sticks */
        li.classList.remove('ce-gutter');
        var gr = g.getBoundingClientRect();
        if (!gr.width) return;
        var walk = doc.createTreeWalker(li, NodeFilter.SHOW_TEXT), n, range = doc.createRange(), tr = null;
        while ((n = walk.nextNode())) {
          if (!n.textContent.trim() || g.contains(n.parentNode)) continue;
          range.selectNodeContents(n);
          var rects = range.getClientRects();
          if (rects.length) { tr = rects[0]; break; }
        }
        if (!tr) return;
        if (!(gr.right <= tr.left || gr.left >= tr.right || gr.bottom <= tr.top || gr.top >= tr.bottom)) li.classList.add('ce-gutter');
      });
    }
    if (win.requestAnimationFrame) win.requestAnimationFrame(gutterItemGrips); else setTimeout(gutterItemGrips, 0);
    /* the preview frame is resized after it renders, so measure again once the width has settled */
    setTimeout(gutterItemGrips, 140);
    if (!win.__ceGutterResize) {
      win.__ceGutterResize = true;
      win.addEventListener('resize', function () { gutterItemGrips(); });
    }

    bindPreviewEvents(doc, win);
  }

  /* ---------------- editing ---------------- */

  function fieldValue(target) {
    var si = Number(target.dataset.si);
    var ii = target.dataset.ii;
    var k = target.dataset.k;
    var section = state.sections[si];
    if (!section) return null;
    if (ii === '' || ii === undefined) return { section: section, key: k, value: section[k] };
    var item = (section.items || [])[Number(ii)];
    if (!item) return null;
    return { section: section, item: item, key: k, value: item[k] };
  }

  /* Word-level bold and italic, stored as the two marks the page already understands: **bold** and
     *italic*. The page escapes the text first and only then turns those marks into <strong> and <em>,
     so nothing else can ever come out of it, and text that carries no marks renders exactly as before.
     Wrapping works on a selection; with nothing selected the field's own B and I still apply. */
  function markWrap(text, a, b, kind) {
    var open = kind === 'bold' ? '**' : '*';
    var sel = text.slice(a, b);
    /* already marked: take it off rather than doubling it */
    var before = text.slice(Math.max(0, a - open.length), a);
    var after = text.slice(b, b + open.length);
    if (before === open && after === open) {
      return { text: text.slice(0, a - open.length) + sel + text.slice(b + open.length), from: a - open.length, to: b - open.length };
    }
    var inner = open + sel + open;
    return { text: text.slice(0, a) + inner + text.slice(b), from: a + inner.length, to: a + inner.length };
  }

  /* what the language box suggests: this section's languages first, then the campaign's, then the
     ones a campaign like this is likely to need. Typed words are always accepted. */
  function langOptions(section) {
    var known = ['English', 'Hindi', 'Kannada', 'Tamil', 'Telugu', 'Malayalam', 'Marathi', 'Bengali', 'Gujarati', 'Punjabi', 'Odia', 'Urdu'];
    var out = [];
    var push = function (v) {
      v = String(v == null ? '' : v).trim();
      if (!v) return;
      if (out.some(function (o) { return o.toLowerCase() === v.toLowerCase(); })) return;
      out.push(v);
    };
    ((section && section.items) || []).forEach(function (row) { push(row && row.lang); });
    try { CS.languageEntries(state).forEach(function (l) { push(l.name); }); } catch (e) {}
    known.forEach(push);
    return out;
  }

  function langListFor(box) {
    var field = box.closest('.field');
    var list = field && field.querySelector('.langfield__list');
    return list || null;
  }

  function showLangList(box) {
    var list = langListFor(box);
    if (!list) return;
    guardListTaps(list);
    var si = Number(box.dataset.si);
    var all = langOptions(state.sections[si]);
    /* on the way in the whole list is offered; once he types, it narrows */
    var typed = box.dataset.langFresh === '1' ? '' : String(box.value || '').trim().toLowerCase();
    var shown = all.filter(function (o) {
      var low = o.toLowerCase();
      if (!typed) return true;
      return low.indexOf(typed) === 0 || low.indexOf(typed) > 0;
    }).filter(function (o) { return o.toLowerCase() !== typed; }).slice(0, 6);
    if (!shown.length) { hideLangList(box); return; }
    list.innerHTML = shown.map(function (o) {
      return '<button type="button" class="langfield__item" role="option" data-langpick="' + esc(o) + '">' + esc(o) + '</button>';
    }).join('');
    list.hidden = false;
    box.setAttribute('aria-expanded', 'true');
  }

  function hideLangList(box) {
    var list = langListFor(box);
    if (list) { list.hidden = true; list.innerHTML = ''; }
    if (box && box.setAttribute) box.setAttribute('aria-expanded', 'false');
  }

  function wrapSelection(el, kind) {
    if (!el || el.value === undefined) return false;
    var a = el.selectionStart, b = el.selectionEnd;
    if (a === null || a === undefined || a === b) return false;
    var out = markWrap(el.value, a, b, kind);
    if (out.text === el.value) return false;
    el.value = out.text;
    try { el.focus(); el.setSelectionRange(out.from, out.to); } catch (e) {}
    writeField(el, el.value);
    schedulePreview();
    save();
    markEdit(kind === 'bold' ? 'Bold the selection' : 'Italicise the selection');
    return true;
  }

  /* A rich box has no selectionStart, so its selection is wrapped by the range it covers.
     Clicking the panel's B or I takes focus off the box and drops the live selection, so the
     last range inside that box is kept and put back first: the word is wrapped, the rest of
     the field is left alone, and the word stays selected. */
  var richRange = { el: null, range: null };

  function rememberRichRange() {
    try {
      var sel = document.getSelection();
      if (!sel || !sel.rangeCount) return;
      var r = sel.getRangeAt(0);
      var node = r.commonAncestorContainer;
      if (node && node.nodeType === 3) node = node.parentNode;
      var box = node && node.closest ? node.closest('.rte[contenteditable="true"]') : null;
      if (!box) return;
      richRange.el = box;
      richRange.range = r.cloneRange();
    } catch (e) {}
  }
  document.addEventListener('selectionchange', rememberRichRange);

  function richRangeFor(el) {
    /* a live selection inside the box is what the person means, even when it is only a caret;
       the kept range is used when the click took the selection away with it */
    try {
      var sel = document.getSelection();
      if (sel && sel.rangeCount) {
        var r = sel.getRangeAt(0);
        if (el.contains(r.startContainer) && el.contains(r.endContainer)) return r.cloneRange();
      }
    } catch (e) {}
    if (richRange.el === el && richRange.range) {
      var r0 = richRange.range;
      if (el.contains(r0.startContainer) && el.contains(r0.endContainer)) return r0.cloneRange();
    }
    return null;
  }

  function markAncestor(node, el, tag) {
    var n = node && node.nodeType === 3 ? node.parentNode : node;
    while (n && n !== el) {
      if (n.tagName === tag) return n;
      n = n.parentNode;
    }
    return null;
  }

  function selectIn(el, range) {
    try { el.focus({ preventScroll: true }); } catch (e) { try { el.focus(); } catch (e2) {} }
    try {
      var sel = document.getSelection();
      sel.removeAllRanges();
      sel.addRange(range);
      richRange.el = el;
      richRange.range = range.cloneRange();
    } catch (e) {}
  }

  /* ---------------- a link inside a sentence ---------------- */

  function linkAt(el, range) {
    var node = range.startContainer;
    node = node && node.nodeType === 3 ? node.parentNode : node;
    while (node && node !== el) {
      if (node.tagName === 'A') return node;
      node = node.parentNode;
    }
    return null;
  }

  var linkPop = null;

  function closeLinkPop() {
    if (linkPop && linkPop.parentNode) linkPop.parentNode.removeChild(linkPop);
    linkPop = null;
  }

  function applyLink(el, rawHref) {
    var r = richRangeFor(el);
    if (!r || r.collapsed) return false;
    var raw = String(rawHref == null ? '' : rawHref).trim();
    var href = CS.cleanHref(raw);
    /* something typed that is not an address: say so and leave the words as they were */
    if (raw && !href) { toast('That is not an address a page can link to. Try https://…, a /page on your site, or # and a section name.'); return false; }
    var existing = linkAt(el, r);
    var target = null;
    if (existing) {
      if (!href) {
        var parent = existing.parentNode;
        if (!parent) return false;
        while (existing.firstChild) parent.insertBefore(existing.firstChild, existing);
        parent.removeChild(existing);
        target = null;
      } else {
        existing.setAttribute('href', href);
        target = existing;
      }
    } else {
      if (!href) return false;
      target = el.ownerDocument.createElement('a');
      target.setAttribute('href', href);
      try { target.appendChild(r.extractContents()); } catch (e) { return false; }
      if (!target.textContent) return false;
      r.insertNode(target);
    }
    normalizeRich(el);
    stripZwsp(el);
    if (target && el.contains(target)) {
      var after = el.ownerDocument.createRange();
      after.selectNodeContents(target);
      selectIn(el, after);
    }
    writeField(el, readFieldValue(el));
    schedulePreview();
    save();
    markEdit(href ? 'Link the words' : 'Take the link off');
    return true;
  }

  /* the sections of this page that have a name to jump to, offered the same way the menu's link
     picker offers them */
  function anchorChoices() {
    var seen = {}, opts = [];
    (state.sections || []).forEach(function (sec) {
      var a = anchorSlug(sec.anchor);
      if (!a || seen[a]) return;
      seen[a] = 1;
      opts.push('<option value="#' + esc(a) + '">' + esc((CS.SECTION_LABELS[sec.type] || sec.type) + ' \u2014 #' + a) + '</option>');
    });
    return '<label class="linkpop__label" for="linkpop-anchor">Or pick a section</label>' +
      '<select class="input input--sm" id="linkpop-anchor">' +
      '<option value="">' + (opts.length ? 'A section on this page\u2026' : 'No section has a name yet') + '</option>' +
      opts.join('') + '</select>';
  }

  function openLinkPop(btn, el) {
    closeLinkPop();
    var r = richRangeFor(el);
    if (!r || r.collapsed) { toast('Select the words you want to link first.'); return; }
    /* keep the words he selected: the box is about to lose focus to this little panel */
    richRange.el = el;
    richRange.range = r.cloneRange();
    var existing = linkAt(el, r);
    var pop = document.createElement('div');
    pop.className = 'linkpop';
    pop.innerHTML =
      '<label class="linkpop__label" for="linkpop-input">' + (existing ? 'Link address' : 'Link the selected words to') + '</label>' +
      '<input class="input input--sm" id="linkpop-input" type="text" placeholder="https://… or #sources" value="' + esc(existing ? existing.getAttribute('href') : '') + '" autocomplete="off" spellcheck="false">' +
      anchorChoices() +
      '<div class="linkpop__row">' +
      '<button type="button" class="btn btn--primary" data-link-apply="1">' + (existing ? 'Update' : 'Add link') + '</button>' +
      (existing ? '<button type="button" class="btn btn--quiet" data-link-remove="1">Remove link</button>' : '') +
      '<button type="button" class="btn btn--quiet" data-link-cancel="1">Cancel</button>' +
      '</div>';
    document.body.appendChild(pop);
    var br = btn.getBoundingClientRect();
    var w = 320;
    pop.style.width = w + 'px';
    pop.style.left = Math.max(8, Math.min(Math.round(br.left) - 60, window.innerWidth - w - 8)) + 'px';
    pop.style.top = Math.round(br.bottom + 8) + 'px';
    linkPop = pop;
    var input = pop.querySelector('#linkpop-input');
    /* picking a section fills the same box, so one address field covers both a section and an
       outside page, and the words he selected are untouched either way */
    var anchorSel = pop.querySelector('#linkpop-anchor');
    if (anchorSel) anchorSel.addEventListener('change', function () {
      if (!anchorSel.value) return;
      input.value = anchorSel.value;
      try { input.focus(); } catch (e) {}
    });
    try { input.focus(); input.select(); } catch (e) {}
    input.addEventListener('keydown', function (ev) {
      if (ev.key === 'Enter') { ev.preventDefault(); if (applyLink(el, input.value)) closeLinkPop(); }
      else if (ev.key === 'Escape') { ev.preventDefault(); closeLinkPop(); }
    });
    pop.querySelector('[data-link-apply]').addEventListener('click', function () {
      if (applyLink(el, input.value)) closeLinkPop();
    });
    var rm = pop.querySelector('[data-link-remove]');
    if (rm) rm.addEventListener('click', function () { applyLink(el, ''); closeLinkPop(); });
    pop.querySelector('[data-link-cancel]').addEventListener('click', function () { closeLinkPop(); });
  }

  function wrapRichSelection(el, kind) {
    if (!el || !el.isContentEditable) return false;
    var tag = kind === 'bold' ? 'STRONG' : 'EM';
    var r = richRangeFor(el);
    /* nothing selected: the Type row's own B and I stay the whole-field control */
    if (!r || r.collapsed) return false;
    var doc = el.ownerDocument;
    var host = markAncestor(r.startContainer, el, tag);
    var first = null, last = null, wrap = null;
    if (host && markAncestor(r.endContainer, el, tag) === host) {
      /* the selection already carries this mark: take it off instead of doubling it */
      var parent = host.parentNode;
      if (!parent) return false;
      first = host.firstChild;
      last = host.lastChild;
      while (host.firstChild) parent.insertBefore(host.firstChild, host);
      parent.removeChild(host);
    } else {
      /* the words already sit in this mark, in part: the rest of them must not change */
      var outer = r.commonAncestorContainer;
      outer = outer && outer.nodeType === 3 ? outer.parentNode : outer;
      var covered = false;
      while (outer && outer !== el) {
        if (outer.tagName === tag) { covered = true; break; }
        outer = outer.parentNode;
      }
      if (covered) {
        selectIn(el, r);
        return true;
      }
      wrap = doc.createElement(tag);
      try { wrap.appendChild(r.extractContents()); } catch (e) { return false; }
      if (!wrap.textContent && !wrap.querySelector('br')) return false;
      r.insertNode(wrap);
    }
    normalizeRich(el);
    stripZwsp(el);
    var after = doc.createRange();
    if (wrap && el.contains(wrap)) after.selectNodeContents(wrap);
    else if (first && last && el.contains(first) && el.contains(last)) { after.setStartBefore(first); after.setEndAfter(last); }
    else { after.selectNodeContents(el); after.collapse(true); }
    selectIn(el, after);
    writeField(el, readFieldValue(el));
    schedulePreview();
    save();
    markEdit(kind === 'bold' ? 'Bold the selection' : 'Italicise the selection');
    return true;
  }

  /* what a field currently holds. A rich box carries markup, so it is reduced to the three allowed
     tags on the way in: whatever a paste or a keystroke produced, only strong, em and br survive. */
  /* the three boxes on the default DP start with words rather than empty, so the second DP works
     the moment it is switched on. Only an empty box is filled. */
  function campaignNoun() {
    /* the project's own text says whether it calls itself a movement or a campaign, so the line
       reads the way the campaign does; a project that never says either gets campaign */
    var words = '';
    try {
      words = JSON.stringify(state).toLowerCase().replace(/data:[^"']*/g, ' ');
    } catch (e) {
      words = String((state.campaign && state.campaign.name) || '').toLowerCase();
    }
    var mov = (words.match(/\bmovement\b/g) || []).length;
    var camp = (words.match(/\bcampaign\b/g) || []).length;
    return mov > camp ? 'movement' : 'campaign';
  }

  function defaultDpLine() {
    var name = String((state.campaign && state.campaign.name) || '').trim();
    if (!name) return 'I support the campaign';
    return 'I support the ' + name + ' ' + campaignNoun();
  }

  function prefillDefaultDp(section) {
    if (!section) return;
    if (!String(section.defaultLabel || '').trim()) section.defaultLabel = 'Default';
    if (!String(section.defaultButtonLabel || '').trim()) section.defaultButtonLabel = 'Download the default DP';
    if (!String(section.defaultLine || '').trim()) section.defaultLine = defaultDpLine();
  }

  function readFieldValue(t) {
    if (!t || !t.isContentEditable) return t ? t.value : '';
    var html = String(t.innerHTML || '');
    /* the browser's own line boxes become breaks, which is what they look like */
    html = html.replace(/<div[^>]*>/gi, '<br>').replace(/<\/div>/gi, '').replace(/<p[^>]*>/gi, '<br>').replace(/<\/p>/gi, '');
    var clean = CS.sanitizeInline(html);
    clean = clean.replace(/^(<br>)+/i, '').replace(/(<br>)+$/i, '');
    return clean;
  }

  /* after a keystroke command the browser may have written <b> or <i>; put it back in our own words
     without touching the caret */
  function normaliseRichBox(t) {
    var html = String(t.innerHTML || '');
    if (!/<(b|i)\b/i.test(html)) return;
    var sel = null;
    try {
      var s0 = window.getSelection();
      if (s0 && s0.rangeCount) sel = s0.getRangeAt(0).cloneRange();
    } catch (e) {}
    t.innerHTML = html.replace(/<(\/?)b\b[^>]*>/gi, '<$1strong>').replace(/<(\/?)i\b[^>]*>/gi, '<$1em>');
    if (sel) {
      try { var s1 = window.getSelection(); s1.removeAllRanges(); s1.addRange(sel); } catch (e) {}
    }
  }

  function writeField(target, value) {
    var si = Number(target.dataset.si);
    var ii = target.dataset.ii;
    var k = target.dataset.k;
    var lang = target.dataset.lang;
    var section = state.sections[si];
    if (!section) return;
    if (k === 'code') value = CS.cleanCode(value);
    if (lang && lang !== primaryLang()) {
      section.tr = section.tr || {};
      var key = trKey(ii === undefined ? '' : ii, k, section);
      var follow = target.closest('.field') && target.closest('.field').querySelector('[data-follows-default]');
      if (follow) follow.remove();
      section.tr[key] = section.tr[key] || {};
      section.tr[key][lang] = value;
      return;
    }
    if (ii === '' || ii === undefined) section[k] = value;
    else {
      var item = (section[secondListKey(section, k)] || [])[Number(ii)];
      if (item) {
        /* the headline and the button text are two separate fields. An item written before the
           headline existed has no title key, so the page shows its button text as the headline;
           the first time either one is edited the other keeps the words it was showing, so the
           two never move together again. */
        if (k === 'label' || k === 'title') {
          var other = k === 'label' ? 'title' : 'label';
          if (!Object.prototype.hasOwnProperty.call(item, other)) {
            item[other] = String(item[k] == null ? '' : item[k]);
          }
        }
        item[k] = value;
      }
    }
  }

  /* the marker drawing box: the page takes the code as it changes, so a paste shows at once
     instead of waiting for the box to lose focus */
  var markerSvgTimer = 0;
  els.form.addEventListener('input', function (e) {
    var t = e.target;
    if (!t || !t.dataset || t.dataset.k !== 'markerSvg') return;
    var value = t.value, si = Number(t.dataset.si);
    clearTimeout(markerSvgTimer);
    markerSvgTimer = setTimeout(function () {
      var sec = state.sections[si];
      if (!sec) return;
      if (String(value || '').trim()) { sec.markerSvg = value; delete sec.markerPng; }
      else delete sec.markerSvg;
      renderForm();
      schedulePreview();
      save();
    }, 260);
  });

  els.form.addEventListener('input', function (e) {
    var t = e.target;
    if (t.dataset && t.dataset.ck) {
      var ckSec = state.sections[Number(t.dataset.si)];
      if (ckSec) {
        ckSec[t.dataset.ck] = !!t.checked;
        schedulePreview();
        save();
        markEdit(t.checked ? 'Show numbers on the points' : 'Hide the numbers on the points');
      }
      return;
    }
    if (t.dataset && t.dataset.k === 'markerSize') {
      var szSec = state.sections[Number(t.dataset.si)];
      if (!szSec) return;
      var raw = String(t.value == null ? '' : t.value).replace(/[^0-9]/g, '');
      var n = raw ? Math.round(Number(raw)) : 24;
      if (!isFinite(n) || !n) n = 24;
      if (n < 8) n = 8;
      if (n > 96) n = 96;
      szSec.markerSize = n;
      schedulePreview(); save(); markEdit('Marker size ' + n + 'px');
      return;
    }
    if (t.dataset && t.dataset.markerFile) {
      var mkSec = state.sections[Number(t.dataset.si)];
      var mkFile = t.files && t.files[0];
      if (!mkSec || !mkFile) return;
      var mkKind = t.dataset.markerFile;
      var mkReader = new FileReader();
      mkReader.onload = function () {
        if (mkKind === 'svg') { mkSec.markerSvg = String(mkReader.result || ''); delete mkSec.markerPng; }
        else { mkSec.markerPng = String(mkReader.result || ''); }
        renderForm(); schedulePreview(); save();
        markEdit(mkKind === 'svg' ? 'A drawing for the bar' : 'A picture for the bar');
      };
      if (mkKind === 'svg') mkReader.readAsText(mkFile); else mkReader.readAsDataURL(mkFile);
      return;
    }
    if (t.dataset && t.dataset.markerClear) {
      var clSec = state.sections[Number(t.dataset.si)];
      if (clSec) {
        delete clSec.markerSvg; delete clSec.markerPng;
        renderForm(); schedulePreview(); save(); markEdit('The marker slot emptied');
      }
      return;
    }
    if (t.dataset && t.dataset.ch) {
      var chSec = state.sections[Number(t.dataset.si)];
      if (chSec) {
        chSec.channels = chSec.channels || {};
        chSec.channels[t.dataset.ch] = !!t.checked;
        var choice = document.getElementById('button-style-' + t.dataset.si + '-' + t.dataset.ch);
        if (choice) choice.closest('[data-button-look]').hidden = !t.checked;
        schedulePreview();
        save();
        markEdit('Change the share buttons');
      }
      return;
    }
    if (t.dataset && t.dataset.buttonChoice) {
      var secButton = state.sections[Number(t.dataset.si)], slot = t.dataset.buttonChoice;
      if (!secButton) return;
      var itemMatch = /^item-(\d+)$/.exec(slot);
      if (itemMatch) {
        var row = (secButton.items || [])[Number(itemMatch[1])];
        if (!row) return;
        if (t.value) row.buttonStyle = t.value;
        else delete row.buttonStyle;
      } else {
        secButton.buttonStyles = secButton.buttonStyles || {};
        if (t.value) secButton.buttonStyles[slot] = t.value;
        else delete secButton.buttonStyles[slot];
      }
      schedulePreview(); save(); markEdit('Change a button style');
      return;
    }
    if (t.dataset && t.dataset.sharedButton !== undefined) {
      var shared = state.sections[Number(t.dataset.sharedButton)];
      if (!shared) return;
      if (t.value) shared.sharedButtonStyle = t.value;
      else delete shared.sharedButtonStyle;
      schedulePreview(); save(); markEdit('Change the section button style');
      return;
    }
    if (t.dataset && t.dataset.sectionSize !== undefined) {
      var sized = state.sections[Number(t.dataset.sectionSize)];
      if (!sized || !CS.sharedSectionType(sized.type) || !t.validity.valid) return;
      if (t.value === '') delete sized.sectionTextSize;
      else sized.sectionTextSize = Number(t.value);
      schedulePreview(); save(); markEdit('Change the section font size');
      return;
    }
    /* a row added by hand: its link, or the mark it carries */
    if (t.dataset && (t.dataset.extraUrl !== undefined || t.dataset.extraIcon !== undefined)) {
      state.campaign.socialExtra = state.campaign.socialExtra || [];
      var extraRow = state.campaign.socialExtra[Number(t.dataset.extraUrl !== undefined ? t.dataset.extraUrl : t.dataset.extraIcon)];
      if (!extraRow) { extraRow = state.campaign.socialExtra[Number(t.dataset.extraUrl !== undefined ? t.dataset.extraUrl : t.dataset.extraIcon)] = { icon: 'globe', url: '' }; }
      if (t.dataset.extraUrl !== undefined) extraRow.url = String(t.value || '').trim();
      else extraRow.icon = String(t.value || 'globe');
      schedulePreview();
      save();
      markEdit('Edit the social links');
      return;
    }
    /* the footer's social row is one set of links for the whole campaign. An emptied row is kept
       as empty rather than forgotten, so that profile drops out instead of falling back to the default. */
    if (t.dataset && t.dataset.social) {
      state.campaign.social = state.campaign.social || {};
      state.campaign.social[t.dataset.social] = String(t.value || '').trim();
      schedulePreview();
      save();
      markEdit('Edit the social profiles');
      return;
    }
    if (t.dataset && t.dataset.camp) {
      if (editLang !== primaryLang() && LOCAL_CAMPAIGN.indexOf(t.dataset.camp) >= 0) setLocaleText(state.campaign, t.dataset.camp, editLang, t.value);
      else if (SIZE_KEYS[t.dataset.camp]) {
        var sizeRaw = String(t.value).trim();
        if (sizeRaw === '') delete state.campaign[t.dataset.camp];
        else state.campaign[t.dataset.camp] = Number(sizeRaw);
      }
      else if (t.dataset.camp === 'photoRadius' && String(t.value).trim() === '') delete state.campaign.photoRadius;
      /* a campaign that carries its own credit sentence keeps it in the same field, so typing
         there still changes the footer rather than doing nothing */
      else if (t.dataset.camp === 'footerText' && campaignCredit()) state.campaign.creditLine = t.value;
      else state.campaign[t.dataset.camp] = t.value;
      if (t.dataset.camp === 'accent') { setAccentHex(t.value); renderThemes(); }
      schedulePreview();
      save();
      markEdit('Edit the campaign details');
      return;
    }
    /* the section's own background, typed as a hex. Empty means the campaign's own background. */
    if (t.dataset && t.dataset.k === 'bg' && t.type === 'text') {
      var bgIn = t.value.trim();
      var secForBg = state.sections[Number(t.dataset.si)];
      if (!secForBg) return;
      if (bgIn === '') {
        secForBg.bg = '';
        schedulePreview();
        save();
        markEdit('Use the campaign background');
        return;
      }
      if (/^#[0-9a-f]{3}$/i.test(bgIn)) bgIn = '#' + bgIn[1] + bgIn[1] + bgIn[2] + bgIn[2] + bgIn[3] + bgIn[3];
      if (!/^#[0-9a-f]{6}$/i.test(bgIn)) return;
      secForBg.bg = bgIn.toLowerCase();
      var swatch = document.getElementById('sbg-' + t.dataset.si);
      if (swatch) swatch.value = secForBg.bg;
      schedulePreview();
      save();
      markEdit('Change the section background');
      return;
    }
    /* the share picture by link: stored where the upload stores it, and used as it is */
    if (t.dataset && t.dataset.campimgurl) {
      var ck = t.dataset.campk;
      var cv = String(t.value || '').trim();
      var cstatus = t.parentNode && t.parentNode.querySelector('[data-campstatus]');
      if (!cv) {
        state.campaign[ck] = '';
        if (cstatus) { cstatus.textContent = ''; cstatus.className = 'field__status'; }
        paintCampImage(t);
        schedulePreview(); save(); markEdit('Clear the share picture link');
        return;
      }
      if (!/^(https?:)?\/\//i.test(cv)) {
        if (cstatus) { cstatus.textContent = 'That is not a link. Paste one that starts with https://'; cstatus.className = 'field__status field__status--bad'; }
        return;
      }
      state.campaign[ck] = cv;
      if (cstatus) { cstatus.textContent = 'Checking the link\u2026'; cstatus.className = 'field__status'; }
      paintCampImage(t);
      schedulePreview(); save(); markEdit('Use a linked share picture');
      var cprobe = new Image();
      cprobe.onload = function () {
        var w = cprobe.naturalWidth, h = cprobe.naturalHeight;
        /* far from 1200 by 630 is a warning, never a refusal: he keeps whatever he picks */
        var off = h ? Math.abs((w / h) - (1200 / 630)) / (1200 / 630) : 1;
        var text = 'Picture loaded: ' + w + ' \u00d7 ' + h + '. ';
        if (off > 0.1 || w < 600) text += 'A share image is usually 1200 \u00d7 630, so some sites will crop this one to their own shape. It is used as it is.';
        else text += 'It stays a link in the export, and the share tags point at it.';
        if (cstatus) { cstatus.textContent = text; cstatus.className = 'field__status'; }
      };
      cprobe.onerror = function () {
        if (cstatus) { cstatus.textContent = 'That address did not load a picture. The share tags would point at a picture that is not there.'; cstatus.className = 'field__status field__status--bad'; }
      };
      cprobe.src = cv;
      return;
    }

    /* a picture given by link: the same slot the upload writes, so nothing downstream cares */
    if (t.dataset && t.dataset.imgurl) {
      var lv = String(t.value || '').trim();
      var status = t.parentNode && t.parentNode.querySelector('[data-imgstatus]');
      if (!lv) {
        writeField(t, '');
        if (status) { status.textContent = ''; status.className = 'field__status'; }
        paintImageBox(t);
        schedulePreview(); save(); markEdit('Clear the picture link');
        return;
      }
      if (!/^(https?:)?\/\//i.test(lv)) {
        if (status) { status.textContent = 'That is not a link. Paste one that starts with https://'; status.className = 'field__status field__status--bad'; }
        return;
      }
      writeField(t, lv);
      if (status) { status.textContent = 'Checking the link\u2026'; status.className = 'field__status'; }
      schedulePreview(); save(); markEdit('Use a linked picture');
      var probe = new Image();
      probe.onload = function () {
        if (status) { status.textContent = 'Picture loaded: ' + probe.naturalWidth + ' \u00d7 ' + probe.naturalHeight + '. It stays a link in the export.'; status.className = 'field__status'; }
        paintImageBox(t);
      };
      probe.onerror = function () {
        if (status) { status.textContent = 'That address did not load a picture. The page will show nothing rather than a broken image.'; status.className = 'field__status field__status--bad'; }
      };
      probe.src = lv;
      return;
    }

    /* the hero's photo list: a link adds one more picture, it does not replace the list */
    if (t.dataset && t.dataset.heroPhotoLink !== undefined) {
      var hl = String(t.value || '').trim();
      var addNote = t.parentNode && t.parentNode.querySelector('.photo-add__note');
      if (!hl) { if (addNote) { addNote.textContent = ''; addNote.className = 'photo-add__note'; } return; }
      if (!/^(https?:)?\/\//i.test(hl)) {
        if (addNote) { addNote.textContent = 'That is not a link. Paste one that starts with https://'; addNote.className = 'photo-add__note photo-add__note--bad'; }
        return;
      }
      var hsec2 = state.sections[Number(t.dataset.si)];
      if (!hsec2) return;
      var list2 = heroPhotosOf(hsec2);
      list2.push(hl);
      setHeroPhotos(hsec2, list2);
      afterStructureChange('Add a photo by link');
      /* the note outlives the redraw the add causes, so it is found again after it */
      var probe2 = new Image();
      probe2.onload = function () {
        var n2 = document.querySelector('[data-hero-photo-link]');
        var box2 = n2 && n2.parentNode && n2.parentNode.querySelector('.photo-add__note');
        if (box2) { box2.textContent = 'Photo added: ' + probe2.naturalWidth + ' \u00d7 ' + probe2.naturalHeight + '. It stays a link in the export.'; box2.className = 'photo-add__note'; }
      };
      probe2.onerror = function () {
        var n3 = document.querySelector('[data-hero-photo-link]');
        var box3 = n3 && n3.parentNode && n3.parentNode.querySelector('.photo-add__note');
        if (box3) { box3.textContent = 'That address did not load a picture. The page will show nothing rather than a broken image.'; box3.className = 'photo-add__note photo-add__note--bad'; }
      };
      probe2.src = hl;
      return;
    }

    if (t.dataset && t.dataset.k && t.dataset.si !== undefined) {
      /* renaming a section's anchor carries the menu link with it, so the word does not vanish from
         the menu the moment it is retyped */
      var anchorBefore = t.dataset.k === 'anchor' ? String((state.sections[Number(t.dataset.si)] || {}).anchor || '') : '';
      if (t.dataset.k === 'url' && t.value === '__outside') {
        /* the word in the picker is not an address: it only sends the hand to the box below */
        var outBox = t.closest('.field') && t.closest('.field').querySelector('input[id$="-out"]');
        if (outBox) { outBox.focus(); outBox.select(); }
        return;
      }
      /* Default, White, Black or a colour of their own: the section's ground */
      if (t.dataset.k === 'bgpick') {
        var secPick = state.sections[Number(t.dataset.si)];
        if (!secPick) return;
        if (t.value === 'photo' || t.value === 'video') {
          secPick.bgType = t.value;
          secPick.bg = '';
        }
        else if (t.value === 'default') { secPick.bg = ''; secPick.bgType = ''; }
        else if (t.value === 'campaign') { secPick.bgType = ''; secPick.bg = 'campaign'; }
        else if (t.value === 'white') { secPick.bgType = ''; secPick.bg = '#ffffff'; }
        else if (t.value === 'black') { secPick.bgType = ''; secPick.bg = '#000000'; }
        else if (t.value === 'custom') {
          secPick.bgType = '';
          var curPick = /^#[0-9a-f]{6}$/i.test(String(secPick.bg || '')) ? secPick.bg.toLowerCase() : '';
          if (!curPick || curPick === '#ffffff' || curPick === '#000000') secPick.bg = campaignBg();
        }
        renderForm();
        schedulePreview();
        save();
        markEdit('Change the section background');
        return;
      }
      /* switching the second DP on puts real words in its three boxes, so the block works the
         moment it appears; a box he has already filled is left exactly as he typed it */
      if (t.dataset.k === 'defaultOn' && t.value === 'yes') prefillDefaultDp(state.sections[Number(t.dataset.si)]);
      writeField(t, readFieldValue(t));
      if (t.dataset.k === 'anchor') {
        var secA = state.sections[Number(t.dataset.si)];
        /* lower case, no spaces: what he types is what the page will use */
        var slugA = anchorSlug(secA && secA.anchor);
        var retyped = !!(secA && slugA !== secA.anchor);
        if (secA) secA.anchor = slugA;
        /* every menu link pointing at the old word follows it, so none is left pointing at nothing */
        var anchorAfter = slugA;
        var oldHash = '#' + String(anchorBefore || '').toLowerCase().replace(/[^a-z0-9-]+/g, '-').replace(/^-+|-+$/g, '');
        var newHash = '#' + anchorAfter;
        if (anchorBefore && anchorAfter && newHash !== oldHash) {
          state.sections.forEach(function (sec) {
            (sec.items || []).forEach(function (it) {
              if (it && String(it.url || '').trim() === oldHash) it.url = newHash;
            });
          });
        }
        if (retyped) {
          /* the panel says what the page will use, so it is redrawn as the word settles */
          var fsiA = t.dataset.si, fkA = t.dataset.k;
          renderForm();
          var againA = els.form.querySelector('[data-k="' + fkA + '"][data-si="' + fsiA + '"][data-ii=""]');
          if (againA) { againA.focus(); try { againA.setSelectionRange(againA.value.length, againA.value.length); } catch (e) {} }
          schedulePreview(); save();
          return;
        }
      }
      if (t.dataset.k === 'code') {
        var codeNow = state.sections[Number(t.dataset.si)];
        if (codeNow && t.value !== codeNow.code) t.value = codeNow.code;
      }
      if (t.dataset.k === 'icon' || /Icon$/.test(t.dataset.k || '')) {
        var pvField = t.closest('.field');
        var pv = pvField ? pvField.querySelector('[data-icon-preview]') : document.querySelector('[data-icon-preview="' + t.dataset.si + '-' + (t.dataset.ii === '' ? 'x' : t.dataset.ii) + '"]');
        if (pv) pv.innerHTML = t.value === 'none' ? '' : CS.iconSvg(t.value);
      }
      if (t.dataset.k === 'caption') {
        var capSec = state.sections[Number(t.dataset.si)];
        var capMeter = t.closest('.field') && t.closest('.field').querySelector('[data-meter="caption"]');
        if (capSec && capMeter) capMeter.textContent = captionMeterText(capSec);
      }
      /* a post link is checked as it is typed: the line under the box says what it found, or why
         no card will be drawn for it */
      if (t.dataset.k === 'url' && (state.sections[Number(t.dataset.si)] || {}).type === 'instagram') {
        var igField = t.closest('.field');
        var igLine = igField && igField.querySelector('[data-igstatus]');
        if (igLine) {
          var igRaw = String(t.value || '').trim();
          var igOk = CS.igPost(igRaw);
          igLine.textContent = igStatusText(igRaw, igOk);
          igLine.className = 'field__status' + (igRaw && !igOk ? ' field__status--bad' : '');
        }
      }
      if (t.dataset.k === 'video' || t.dataset.k === 'coverVideo') {
        var vField = t.closest('.field');
        if (vField) {
          var vs = videoStatus(t.value);
          var vLine = vField.querySelector('.field__status');
          if (!vLine && vs) {
            vLine = document.createElement('p');
            vLine.className = 'field__status';
            t.insertAdjacentElement('afterend', vLine);
          }
          if (vLine) {
            vLine.textContent = vs ? vs.text : '';
            vLine.className = 'field__status' + (vs && !vs.ok ? ' field__status--bad' : '');
          }
        }
      }
      if (/^(?:url|to|off)$/.test(t.dataset.k)) syncActionButtonStyles();
      /* a field can decide which other fields apply (the hero's shade controls exist only for the
         photo-behind style), so a change to that field has to redraw the panel */
      if (t.dataset.k === 'kind') { renderForm(); schedulePreview(); save(); markEdit('Change an action type'); return; }
      if (t.dataset.k) {
        /* a choice that decides which other fields apply, in the section or on one of its cards,
           redraws the panel at once, so fields that no longer apply are gone rather than greyed */
        var secForWhen = state.sections[Number(t.dataset.si)];
        var specForWhen = secForWhen && SCHEMA[secForWhen.type];
        var drivesWhen = false;
        if (specForWhen) {
          var setsForWhen = [secFields(specForWhen), specForWhen.list && specForWhen.list.fields, specForWhen.list2 && specForWhen.list2.fields];
          var kNow = t.dataset.k;
          drivesWhen = setsForWhen.some(function (set) {
            return set && set.some(function (f) {
              if (!f.when) return false;
              if (f.whenKey) return f.whenKey === kNow;
              if (f.whenAll) return f.whenAll.some(function (c) { return c.k === kNow; });
              return kNow === 'layout';
            });
          });
        }
        if (drivesWhen) {
          /* the panel is rebuilt, so the field the change came from is put back in focus: the same
             choice stays under the hand, and a keyboard keeps its place */
          var fsi = t.dataset.si, fii = t.dataset.ii, fk = t.dataset.k;
          renderForm(); schedulePreview(); save(); markEdit('Change the style');
          var again = els.form.querySelector('[data-k="' + fk + '"][data-si="' + fsi + '"][data-ii="' + (fii === '' ? '' : fii) + '"]');
          if (again) { try { again.focus(); } catch (e) {} }
          return;
        }
      }
      // keep the section summary line in step without re-rendering the form
      var li = t.closest('li.sec');
      if (li) {
        var si = Number(t.dataset.si);
        var sum = li.querySelector('.sec__summary');
        if (sum && state.sections[si]) sum.textContent = sectionSummary(state.sections[si]);
      }
      schedulePreview();
      save();
      markEdit('Edit text');
    }
  });

  /* a description updates as it is typed, so the page behind the panel keeps up */
  function writeAlt(t) {
    var asec = state.sections[Number(t.dataset.altSi)];
    if (!asec) return;
    var aii = t.dataset.altIi;
    var host = (aii === '' || aii === undefined) ? asec : ((asec.items || [])[Number(aii)] || null);
    if (!host) return;
    if (editLang !== primaryLang()) setLocaleText(asec, altKey(aii,t.dataset.altK), editLang, t.value);
    else altStore(host)[t.dataset.altK] = t.value;
    save();
    markEdit('Picture description');
    renderPreview();
  }

  function writePhotoAlt(t) {
    var psec = state.sections[Number(t.dataset.si)];
    if (!psec) return;
    if (editLang !== primaryLang()) setLocaleText(psec, 'photoAlts.' + t.dataset.photoAlt, editLang, t.value);
    else {
      psec.photoAlts = psec.photoAlts || [];
      psec.photoAlts[Number(t.dataset.photoAlt)] = t.value;
    }
    save();
    markEdit('Picture description');
    renderPreview();
  }

  /* the type of one piece of text: size in pixels, bold, italic. Typing a size never rewrites the
     box under him; the clamp lands when he leaves the field. */
  function writeType(t) {
    var sec = state.sections[Number(t.dataset.typeSi)];
    if (!sec) return;
    var key = sizeKey(t.dataset.typeIi, t.dataset.typeK);
    var raw = String(t.value == null ? '' : t.value).replace(/[^\d]/g, '');
    if (raw === '') setType(sec, key, { size: null });
    else {
      var n = Math.round(Number(raw));
      if (!isFinite(n)) return;
      setType(sec, key, { size: Math.max(TYPE_MIN, Math.min(TYPE_MAX, n)) });
    }
    save();
    markEdit('Change the text size');
    schedulePreview();
  }

  els.form.addEventListener('input', function (e) {
    var t = e.target;
    if (!t || !t.dataset) return;
    if (t.dataset.langtext) { t.dataset.langFresh = '0'; showLangList(t); }
    if (t.dataset.altK !== undefined) writeAlt(t);
    else if (t.dataset.photoAlt !== undefined) writePhotoAlt(t);
    else if (t.dataset.typeField === 'size') writeType(t);
  });

  els.form.addEventListener('paste', function (e) {
    var t = e.target;
    if (!t || !t.isContentEditable) return;
    e.preventDefault();
    var text = '';
    try { text = (e.clipboardData || window.clipboardData).getData('text/plain') || ''; } catch (err) { text = ''; }
    /* plain text only: no styling, no tags, nothing from the clipboard's own HTML */
    document.execCommand('insertText', false, text);
    writeField(t, readFieldValue(t));
    schedulePreview();
    save();
  });

  els.form.addEventListener('keydown', function (e) {
    var box = e.target;
    if (box && box.dataset && box.dataset.langtext && e.key === 'Escape') { hideLangList(box); return; }
    if (box && box.isContentEditable && e.key === 'Enter' && box.getAttribute('data-one-line') === '1') {
      e.preventDefault();
      return;
    }
    if (box && box.isContentEditable && (e.metaKey || e.ctrlKey) && !e.altKey) {
      var rk = String(e.key || '').toLowerCase();
      if (rk === 'k') {
        e.preventDefault();
        var parts = String(box.id || '').replace(/^f-/, '').split('-');
        var lb = document.querySelector('button[data-type-link][data-type-si="' + parts[0] + '"][data-type-ii="' + (parts[1] === 'x' ? '' : parts[1]) + '"][data-type-k="' + parts.slice(2).join('-') + '"]');
        if (lb) openLinkPop(lb, box);
        return;
      }
      if (rk === 'b' || rk === 'i') {
        e.preventDefault();
        if (wrapRichSelection(box, rk === 'b' ? 'bold' : 'italic')) return;
        /* nothing selected: the next words typed carry the mark, the words already there stay as they are */
        document.execCommand(rk === 'b' ? 'bold' : 'italic', false, null);
        writeField(box, readFieldValue(box));
        schedulePreview();
        save();
        markEdit(rk === 'b' ? 'Bold the selection' : 'Italicise the selection');
        return;
      }
    }
    if (!(e.metaKey || e.ctrlKey) || e.altKey) return;
    var k = String(e.key || '').toLowerCase();
    if (k !== 'b' && k !== 'i') return;
    var t = e.target;
    if (!t || (t.tagName !== 'TEXTAREA' && t.tagName !== 'INPUT') || !t.dataset || !t.dataset.k) return;
    e.preventDefault();
    wrapSelection(t, k === 'b' ? 'bold' : 'italic');
  });

  els.form.addEventListener('focusin', function (e) {
    var t = e.target;
    if (t && t.dataset && t.dataset.langtext) { t.dataset.langFresh = '1'; showLangList(t); }
  });

  els.form.addEventListener('focusout', function (e) {
    var t = e.target;
    if (t && t.dataset && t.dataset.langtext) setTimeout(function () { hideLangList(t); }, 160);
  });

  els.form.addEventListener('change', function (e) {
    var t = e.target;
    if (t && t.dataset && t.dataset.typeField === 'size') {
      var sec = state.sections[Number(t.dataset.typeSi)];
      var key = sec ? sizeKey(t.dataset.typeIi, t.dataset.typeK) : '';
      var cur = sec ? typeOf(sec, key) : null;
      t.value = cur && cur.size ? String(cur.size) : '';
    }
  });

  els.form.addEventListener('change', function (e) {
    var t = e.target;
    /* the size of one piece of text */
    if (t.dataset && t.dataset.sizeK !== undefined) {
      var ssi = Number(t.dataset.sizeSi);
      var sii = t.dataset.sizeIi;
      var skey = sizeKey(sii, t.dataset.sizeK);
      var ssec = state.sections[ssi];
      if (ssec) {
        ssec.sizes = ssec.sizes || {};
        if (t.value) ssec.sizes[skey] = t.value;
        else delete ssec.sizes[skey];
        if (!Object.keys(ssec.sizes).length) delete ssec.sizes;
        save();
        markEdit('Text size');
        renderPreview();
      }
      return;
    }
    if (t.dataset && t.dataset.altK !== undefined) {
      writeAlt(t);
      return;
    }
    if (t.dataset && t.dataset.photoAlt !== undefined) {
      writePhotoAlt(t);
      return;
    }
    if (t.type === 'file' && t.dataset.img) handleImagePick(t);
    if (t.type === 'file' && t.dataset.pagefile) handlePagePick(t);
    if (t.type === 'file' && t.dataset.campimg) handleCampImagePick(t);
    if (t.type === 'file' && t.dataset.heroPhoto) handleHeroPhoto(t);
  });

  document.addEventListener('click', function (e) {
    var closer = e.target.closest && e.target.closest('[data-act="note-close"]');
    if (closer && els.uploadNote) { els.uploadNote.hidden = true; }
  });

  els.form.addEventListener('click', function (e) {
    var pick = e.target.closest && e.target.closest('[data-langpick]');
    if (pick) {
      var box = pick.closest('.field') && pick.closest('.field').querySelector('[data-langtext]');
      if (box) {
        box.value = pick.getAttribute('data-langpick');
        box.dispatchEvent(new Event('input', { bubbles: true }));
        hideLangList(box);
        try { box.focus(); } catch (err) {}
      }
      return;
    }
    var linkBtn = e.target.closest && e.target.closest('button[data-type-link]');
    if (linkBtn) {
      var linkField = document.getElementById('f-' + linkBtn.dataset.typeSi + '-' + (linkBtn.dataset.typeIi === '' ? 'x' : linkBtn.dataset.typeIi) + '-' + linkBtn.dataset.typeK);
      if (linkField) openLinkPop(linkBtn, linkField);
      return;
    }
    var typeBtn = e.target.closest('button[data-type-bold],button[data-type-italic],button[data-type-upper]');
    if (typeBtn) {
      /* a selection inside the field means "this word", not "this whole field" */
      var markKind = typeBtn.hasAttribute('data-type-bold') ? 'bold' : (typeBtn.hasAttribute('data-type-upper') ? 'upper' : 'italic');
      var targetField = document.getElementById('f-' + typeBtn.dataset.typeSi + '-' + (typeBtn.dataset.typeIi === '' ? 'x' : typeBtn.dataset.typeIi) + '-' + typeBtn.dataset.typeK);
      /* B and I can be put on one word. Capitals cannot: they are a property of the whole field,
         so a selection is left alone rather than wrapped (wrapping it used to write marks into the
         words themselves) */
      if (markKind !== 'upper') {
        if (targetField && targetField.getAttribute('data-nomarks') !== '1' && wrapSelection(targetField, markKind)) return;
        if (targetField && wrapRichSelection(targetField, markKind)) return;
      }
      var tsec = state.sections[Number(typeBtn.dataset.typeSi)];
      if (!tsec) return;
      var tkey = sizeKey(typeBtn.dataset.typeIi, typeBtn.dataset.typeK);
      var on = typeBtn.getAttribute('aria-pressed') === 'true';
      if (typeBtn.hasAttribute('data-type-bold')) setType(tsec, tkey, { bold: on ? null : true });
      else if (markKind === 'upper') setType(tsec, tkey, { upper: on ? null : true });
      else setType(tsec, tkey, { italic: on ? null : true });
      typeBtn.setAttribute('aria-pressed', on ? 'false' : 'true');
      /* the case control is about the whole field, so it says so plainly */
      if (markKind === 'upper') {
        toast(on ? 'Capitals off.' : 'Capitals on. The words themselves are not changed.');
      } else {
        /* nothing was selected, so this is the whole field: say so rather than change it quietly */
        toast((on ? 'No ' + (markKind === 'bold' ? 'bold' : 'italic') + ' for the whole field.' : (markKind === 'bold' ? 'Bold' : 'Italic') + ' for the whole field.') + ' Select a word first to change only that word.');
      }
      save();
      markEdit(markKind === 'upper' ? (on ? 'Capitals off' : 'Capitals on') : (on ? 'Remove bold' : 'Make it stronger'));
      schedulePreview();
      return;
    }

    var heroRemove = e.target.closest('button[data-hero-photo-remove]');
    if (heroRemove) {
      var hsi = Number(heroRemove.dataset.si);
      var hsec = state.sections[hsi];
      if (hsec) {
        var hlist = heroPhotosOf(hsec);
        var gone = Number(heroRemove.getAttribute('data-hero-photo-remove'));
        hlist.splice(gone, 1);
        if (Array.isArray(hsec.photoAlts)) hsec.photoAlts.splice(gone,1);
        if (hsec.tr) {
          var rekeyed = {};
          Object.keys(hsec.tr).forEach(function (key) {
            var m = /^photoAlts\.(\d+)$/.exec(key), to = m && Number(m[1]);
            if (m && to === gone) return;
            rekeyed[m && to > gone ? 'photoAlts.' + (to-1) : key] = hsec.tr[key];
          });
          hsec.tr = rekeyed;
        }
        setHeroPhotos(hsec, hlist);
        /* the last photo gone means the hero has no picture, so the choice follows rather than lying */
        if (!hlist.length) hsec.showPhoto = 'no';
        afterStructureChange('Remove a hero photo');
      }
      return;
    }
    var camp = e.target.closest('button[data-campimg-remove]');
    if (camp) {
      state.campaign[camp.getAttribute('data-campimg-remove')] = '';
      renderCampaignImages();
      renderPreview();
      save();
      return;
    }
    var btn = e.target.closest('button[data-act]');
    if (!btn) return;
    var act = btn.dataset.act;
    var si = Number(btn.dataset.si);
    var ii = btn.dataset.ii === undefined || btn.dataset.ii === '' ? null : Number(btn.dataset.ii);
    var section = state.sections[si];
    /* a few actions belong to the campaign rather than to a section */
    if (!section && act !== 'drag' && act !== 'social-add' && act !== 'social-remove') return;

    if (act === 'toggle') {
      /* on the phone a row opens that section on a screen of its own; there is no folding here */
      if (phPhone() && document.body.classList.contains('ph-reorder')) return;
      if (phPhone() && document.body.classList.contains('ph-list')) { phOpenSection(si); return; }
      var open = btn.getAttribute('aria-expanded') === 'true';
      var body = document.getElementById('sec-body-' + si);
      btn.setAttribute('aria-expanded', open ? 'false' : 'true');
      if (body) body.hidden = open;
      if (open) collapsed.add(section); else collapsed.delete(section);
      /* one block open at a time, on every screen: the panel is one long column, so opening a
         block closes the others and the list stays short enough to move around in */
      if (!open) closeOtherSections(si);
      if (!open) markInPreview(si);
      return;
    }
    if (act === 'up') { moveSection(si, si - 1, 'Move section'); return; }
    if (act === 'down') { moveSection(si, si + 2, 'Move section'); return; }
    if (act === 'dup') {
      var copy = clone(section);
      copy.hidden = false;
      state.sections.splice(si + 1, 0, copy);
      afterStructureChange('Duplicate section');
      toast('Copied. The copy sits just below.');
      return;
    }
    if (act === 'hide') {
      section.hidden = !section.hidden;
      afterStructureChange(section.hidden ? 'Hide section' : 'Show section');
      toast(section.hidden ? 'Hidden. It stays in the editor and is left out of the download.' : 'Shown again on the page.');
      return;
    }
    if (act === 'del') {
      if (!window.confirm('Delete the "' + SCHEMA[section.type].label + '" section?')) return;
      state.sections.splice(si, 1);
      afterStructureChange('Delete section');
      return;
    }
    var lk = btn.getAttribute('data-lk') || '';
    if (act === 'item-fold') {
      var fspec = listSpecFor(section, lk || '');
      if (!fspec) return;
      var fk = si + '|' + fspec.k + '|' + ii;
      var wasFolded = !!foldedItems[fk];
      var total = (section[fspec.k] || []).length;
      /* one card open at a time in a list, the same way the sections behave: opening a card folds
         the others. Folding a card only folds that card, so the rest stay as he left them. */
      if (wasFolded) {
        for (var z = 0; z < total; z++) foldedItems[si + '|' + fspec.k + '|' + z] = true;
        delete foldedItems[fk];
      } else {
        foldedItems[fk] = true;
      }
      var sc = panelScroller();
      var keepTop = sc ? sc.scrollTop : 0;
      renderForm();
      if (sc) sc.scrollTop = keepTop;
      /* the card is redrawn, so put the focus back on its own fold button: without this the
         keyboard drops to the top of the page after every fold */
      var again = document.querySelector('li.sec[data-si="' + si + '"] .item[data-ii="' + ii + '"] .item__fold');
      if (again) { try { again.focus(); } catch (e) { /* not fatal */ } }
      return;
    }
    if (act === 'item-add') {
      var spec = listSpecFor(section, lk);
      var fresh = {};
      secFields(spec).forEach(function (f) { fresh[f.k] = ''; });
      if (spec.fields.some(function (f) { return f.type === 'icon'; })) fresh.icon = CS.suggestIcon();
      if (spec.fields.some(function (f) { return f.k === 'kind'; })) fresh.kind = 'link';
      section[spec.k] = section[spec.k] || [];
      section[spec.k].push(fresh);
      var addedAt = section[spec.k].length - 1;
      /* the card just added is the one that opens */
      for (var q = 0; q <= addedAt; q++) foldedItems[si + '|' + spec.k + '|' + q] = true;
      delete foldedItems[si + '|' + spec.k + '|' + addedAt];
      afterStructureChange('Add ' + spec.name.toLowerCase());
      var firstField = document.querySelector('#form input[data-ii="' + addedAt + '"][data-si="' + si + '"], #form textarea[data-ii="' + addedAt + '"][data-si="' + si + '"]');
      if (firstField) setTimeout(function () { try { firstField.focus(); } catch (e) { /* ignore */ } }, 60);
      return;
    }
    if (act === 'item-del') {
      var dspec = listSpecFor(section, lk);
      var list = section[dspec.k] || [];
      if (ii === null || !list[ii]) return;
      var oldRows = list.slice();
      list.splice(ii, 1);
      remapRowText(section, lk || 'items', oldRows, list);
      clearFold(si, dspec.k);
      afterStructureChange('Delete ' + dspec.name.toLowerCase());
      return;
    }
    if (act === 'item-up' && ii > 0) { moveItem(si, ii, ii - 1, 'Reorder items', lk); return; }
    if (act === 'item-down' && ii !== null && ii < (section[listSpecFor(section, lk).k] || []).length - 1) { moveItem(si, ii, ii + 2, 'Reorder items', lk); return; }
    if (act === 'accent-clear') {
      section.accent = '';
      renderForm();
      renderPreview();
      save();
      pushHistory('Use the campaign colour');
      return;
    }
    if (act === 'social-add') {
      state.campaign.socialExtra = state.campaign.socialExtra || [];
      state.campaign.socialExtra.push({ icon: 'globe', url: '' });
      renderSocialExtra();
      schedulePreview();
      save();
      markEdit('Add a social link');
      var boxes = document.querySelectorAll('#social-extra [data-extra-url]');
      if (boxes.length) { try { boxes[boxes.length - 1].focus(); } catch (e) {} }
      return;
    }
    if (act === 'social-remove') {
      var rmAt = Number(e.target.closest('[data-act="social-remove"]').getAttribute('data-extra'));
      if (state.campaign.socialExtra && state.campaign.socialExtra[rmAt] !== undefined) {
        state.campaign.socialExtra.splice(rmAt, 1);
        renderSocialExtra();
        schedulePreview();
        save();
        markEdit('Remove a social link');
      }
      return;
    }
    if (act === 'bg-clear') {
      section.bg = '';
      section.bgType = '';
      renderForm();
      renderPreview();
      save();
      pushHistory('Use the campaign background');
      return;
    }
    if (act === 'sec-copy') {
      var snip = sectionSnippet(si);
      if (!snip) { toast('This section has nothing to copy yet.'); return; }
      var box = document.getElementById('sec-paste-box-' + si);
      if (box) { box.value = snip; }
      var done = function () { toast('Section code copied. Paste it anywhere you like.'); };
      var fallback = function () {
        var pane = document.getElementById('sec-paste-' + si);
        if (pane) pane.hidden = false;
        if (box) { box.focus(); box.select(); }
        toast('Your browser would not copy for you. The code is in the box below: copy it from there.');
      };
      if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(snip).then(done, fallback);
      else fallback();
      return;
    }
    if (act === 'sec-paste') {
      var pane2 = document.getElementById('sec-paste-' + si);
      if (pane2) { pane2.hidden = false; var b2 = document.getElementById('sec-paste-box-' + si); if (b2) b2.focus(); }
      return;
    }
    if (act === 'sec-paste-cancel') {
      var pane3 = document.getElementById('sec-paste-' + si);
      if (pane3) pane3.hidden = true;
      return;
    }
    if (act === 'sec-paste-go') {
      var box2 = document.getElementById('sec-paste-box-' + si);
      var code = box2 ? String(box2.value || '') : '';
      if (!code.trim()) { toast('Paste the code into the box first.'); return; }
      var was = state.sections[si];
      state.sections.splice(si, 1, {
        type: 'code', tone: (was && was.tone) || 'ink', radius: (was && was.radius) || '0',
        space: (was && was.space) || 'large', anchor: (was && was.anchor) || '', code: code
      });
      renderForm();
      renderPreview();
      save();
      pushHistory('Paste code into a section');
      toast('Section replaced with your pasted code, in the same place.');
      return;
    }
    if (act === 'img-remove' || act === 'page-remove') {
      writeField(btn, '');
      renderForm();
      renderPreview();
      save();
    }
  });

  // Alt + arrow on the drag handle reorders without a mouse
  els.form.addEventListener('keydown', function (e) {
    var t = e.target;
    if (!t.classList || !t.classList.contains('sec__handle')) return;
    var si = Number(t.closest('li.sec').dataset.si);
    if (!e.altKey) return;
    if (e.key === 'ArrowUp' && si > 0) { e.preventDefault(); moveSection(si, si - 1); }
    else if (e.key === 'ArrowDown' && si < state.sections.length - 1) { e.preventDefault(); moveSection(si, si + 2); }
  });

  function afterStructureChange(label) {
    /* adding, removing or moving a block ends any text edit first. The editor holds the page back
       while a word is being typed, and a block added during that hold would not appear until the
       next redraw, which is why a block dragged in from the library could look like it never
       arrived. */
    endInline(true);
    renderForm();
    renderPreview();
    save();
    pushHistory(label || 'Change');
  }

  function moveSection(from, toInsert, label) {
    var arr = state.sections;
    if (from < 0 || from >= arr.length) return;
    /* the header is the top of the page: it does not move and nothing goes above it */
    if (arr[from] && arr[from].type === 'header') { toast('The header stays at the top of the page.'); return; }
    if (toInsert < 0) toInsert = 0;
    if (toInsert > arr.length) toInsert = arr.length;
    if (toInsert === 0 && arr.length && arr[0] && arr[0].type === 'header') toInsert = 1;
    /* where the row would land once it is lifted out. A drop that lands it back where it started
       is nothing at all: the row must not be taken out and left out. */
    var to = toInsert > from ? toInsert - 1 : toInsert;
    if (to === from) return;
    var item = arr.splice(from, 1)[0];
    arr.splice(to, 0, item);
    afterStructureChange(label || 'Move section');
  }

  function remapRowText(sec, listKey, oldRows, newRows) {
    if (!sec.tr) return;
    var next = {};
    Object.keys(sec.tr).forEach(function (original) {
      var key = original, parts = key.split('.');
      if (parts[0] === listKey && /^\d+$/.test(parts[1])) {
        var i = newRows.indexOf(oldRows[Number(parts[1])]);
        if (i < 0) return;
        parts[1] = String(i); key = parts.join('.');
      }
      next[key] = sec.tr[original];
    });
    sec.tr = next;
  }

  function moveItem(si, from, toInsert, label, lk) {
    var section = state.sections[si];
    var list = section && (lk ? section[lk] : section.items);
    if (!list || from < 0 || from >= list.length) return;
    if (toInsert < 0) toInsert = 0;
    if (toInsert > list.length) toInsert = list.length;
    var oldRows=list.slice();
    /* same guard as the sections: a drop on the row's own place moves nothing and deletes nothing */
    var to = toInsert > from ? toInsert - 1 : toInsert;
    if (to === from) return;
    var item = list.splice(from, 1)[0];
    list.splice(to, 0, item);
    remapRowText(section, lk || 'items', oldRows, list);
    afterStructureChange(label || 'Reorder items');
  }

  /* ---------------- images ---------------- */

  /* Reading a picture used to be one FileReader pass, and a JPEG that stumbled there died with
     "That file could not be read." Now the bytes are read, the picture is decoded by whichever route
     the browser offers, and the message says what actually went wrong. */
  function readBytes(file) {
    return new Promise(function (resolve, reject) {
      var reader = new FileReader();
      reader.onerror = function () { reject(new Error('That file could not be read. Try choosing it again.')); };
      reader.onload = function () { resolve(reader.result); };
      reader.readAsArrayBuffer(file);
    });
  }

  function decodePicture(blob) {
    return new Promise(function (resolve, reject) {
      var settled = false;
      function viaImage() {
        var url = URL.createObjectURL(blob);
        var img = new Image();
        img.onload = function () {
          if (settled) return;
          settled = true;
          URL.revokeObjectURL(url);
          resolve(img);
        };
        img.onerror = function () {
          if (settled) return;
          settled = true;
          URL.revokeObjectURL(url);
          reject(new Error('That picture could not be opened. Use a JPG, PNG or WebP picture.'));
        };
        img.src = url;
      }
      if (window.createImageBitmap) {
        window.createImageBitmap(blob).then(function (bmp) {
          if (settled) return;
          settled = true;
          resolve(bmp);
        }, viaImage);
      } else {
        viaImage();
      }
    });
  }

  /* An upload is stored at the width the page shows it at, and as WebP at 0.85: the same picture as
     the JPEG it replaces and usually a third smaller, so the project carries the pixels the page
     uses and not the ones the export throws away. Nothing new appears in the panel: he picks the
     picture as before and this happens on the way in. A browser that cannot write WebP gets JPEG
     instead. The share image asks for JPEG on purpose, because some share cards still refuse WebP.
     If the conversion would not be smaller than the file he picked, his own file is kept. */
  function readAndShrink(file, maxW, fmt) {
    return (async function () {
      var name = file && file.name ? String(file.name) : '';
      var type = file && file.type ? String(file.type) : '';
      var looksImage = /^image\//.test(type) || /\.(jpe?g|png|webp|gif|bmp|avif)$/i.test(name);
      if (!looksImage) throw new Error('That file is not a picture. Use a JPG or PNG.');
      if (/hei[cf]/i.test(type) || /\.(heic|heif)$/i.test(name)) throw new Error('iPhone HEIC pictures are not supported yet. Share or export the picture as a JPG first.');
      if (file.size > 15 * 1024 * 1024) throw new Error('That picture is over 15 MB. Try a smaller one.');
      var bytes = await readBytes(file);
      var blob = new Blob([bytes], { type: type || 'image/jpeg' });
      var img = await decodePicture(blob);
      var sw = img.width || img.naturalWidth || 0;
      var sh = img.height || img.naturalHeight || 0;
      if (!sw || !sh) throw new Error('That picture has no size. Try another one.');
      var limit = Number(maxW) > 0 ? Number(maxW) : 1600;
      var scale = Math.min(1, limit / sw);
      var w = Math.max(1, Math.round(sw * scale));
      var h = Math.max(1, Math.round(sh * scale));
      var canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      var ctx = canvas.getContext('2d');
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(img, 0, 0, w, h);
      if (typeof img.close === 'function') { try { img.close(); } catch (e) { /* older engines */ } }
      var converted = '';
      if (fmt !== 'jpeg') converted = canvas.toDataURL('image/webp', 0.85);
      if (!/^data:image\/webp/i.test(converted)) converted = canvas.toDataURL('image/jpeg', 0.85);
      var made = Math.round(Math.max(0, converted.length - converted.indexOf(',') - 1) * 3 / 4);
      /* his own file is smaller than anything this browser can make of it: keep it as it came */
      if (scale === 1 && made >= bytes.byteLength) return bytesToDataUrl(new Uint8Array(bytes), type || 'image/jpeg');
      return converted;
    })();
  }

  function handleImagePick(input) {
    var file = input.files && input.files[0];
    if (!file) return;
    setStatus('Reading the picture…');
    readAndShrink(file, Number(input.getAttribute('data-maxw')) || 1600).then(function (dataUrl) {
      writeField(input, dataUrl);
      renderForm();
      renderPreview();
      save();
      setStatus('Picture added', 'saved');
    }).catch(function (err) {
      toast(err.message || 'That picture could not be used.');
      setStatus('Picture failed', 'error');
    });
  }

  /* a page he made in the other tool: kept as text in the project, so it survives a reload, the
     export and re-import. 200 KB is the ceiling; the whole project shares the browser's storage. */
  var PAGE_LIMIT = 200 * 1024;
  function handlePagePick(input) {
    var file = input.files && input.files[0];
    if (!file) return;
    if (file.size > PAGE_LIMIT) {
      toast('That page is ' + Math.round(file.size / 1024) + ' KB. The limit is 200 KB.');
      input.value = '';
      return;
    }
    setStatus('Reading the page\u2026');
    var reader = new FileReader();
    reader.onerror = function () { toast('That page could not be read.'); setStatus('Page failed', 'error'); };
    reader.onload = function () {
      writeField(input, String(reader.result || ''));
      renderForm();
      renderPreview();
      save();
      setStatus('Page added', 'saved');
    };
    reader.readAsText(file);
  }

  function handleCampImagePick(input) {
    var file = input.files && input.files[0];
    if (!file) return;
    var key = input.getAttribute('data-campimg');
    setStatus('Reading the picture\u2026');
    readAndShrink(file, key === 'favicon' ? 512 : 1600, 'jpeg').then(function (dataUrl) {
      if (!dataUrl) return;
      state.campaign[key] = dataUrl;
      renderCampaignImages();
      renderPreview();
      save();
      setStatus('Picture added', 'saved');
    }).catch(function (err) {
      toast(err.message || 'That picture could not be used.');
      setStatus('Picture failed', 'error');
    });
  }

  /* ---------------- export ---------------- */

  /* One encoder for every picture the download writes: WebP at 0.85, which looks the same as the
     JPEG it replaces and is usually a third smaller. A browser that cannot write WebP gets JPEG at
     the same quality instead, and the file it writes takes that name. The share image asks for JPEG
     on purpose, because some share cards still refuse WebP. */
  var PICTURE_QUALITY = 0.85;
  function canvasPicture(canvas, fmt) {
    if (fmt !== 'jpeg') {
      var webp = canvas.toDataURL('image/webp', PICTURE_QUALITY);
      if (/^data:image\/webp/i.test(webp)) return webp;
    }
    return canvas.toDataURL('image/jpeg', PICTURE_QUALITY);
  }

  function coverCrop(dataUrl, w, h, fmt) {
    return new Promise(function (resolve, reject) {
      var img = new Image();
      img.onerror = function () { reject(new Error('A picture could not be prepared for export.')); };
      img.onload = function () {
        /* a picture smaller than the box is never blown up past its own pixels: the file would
           only get blurrier and heavier, and it is already as sharp as it can be */
        var tw = w, th = h;
        if (img.width < w || img.height < h) {
          var fit = Math.min(img.width / w, img.height / h);
          if (fit < 1) { tw = Math.max(1, Math.round(w * fit)); th = Math.max(1, Math.round(h * fit)); }
        }
        var scale = Math.max(tw / img.width, th / img.height);
        var sw = tw / scale;
        var sh = th / scale;
        var sx = (img.width - sw) / 2;
        var sy = (img.height - sh) / 2;
        var canvas = document.createElement('canvas');
        canvas.width = tw;
        canvas.height = th;
        canvas.getContext('2d').drawImage(img, sx, sy, sw, sh, 0, 0, tw, th);
        resolve(canvasPicture(canvas, fmt));
      };
      img.src = dataUrl;
    });
  }

  /* the whole picture, on the campaign's paper, inside the box: nothing is cut off, so a wide
     wordmark keeps its words and a tall one keeps its height */
  /* a picture that keeps its own shape: the banner is any size he likes, so it is never cut to a
     slot. It is only scaled down when it is bigger than the page can use, never up. */
  function keepShape(dataUrl, maxW, fmt) {
    return new Promise(function (resolve, reject) {
      var img = new Image();
      img.onerror = function () { reject(new Error('A picture could not be prepared for export.')); };
      img.onload = function () {
        var scale = Math.min(1, maxW / img.width);
        var w = Math.max(1, Math.round(img.width * scale));
        var h = Math.max(1, Math.round(img.height * scale));
        /* already the shape and size this browser writes: nothing to gain by encoding it again */
        if (scale === 1 && /^data:image\/webp/i.test(String(dataUrl))) { resolve(dataUrl); return; }
        var canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        var ctx = canvas.getContext('2d');
        ctx.imageSmoothingQuality = 'high';
        ctx.drawImage(img, 0, 0, w, h);
        resolve(canvasPicture(canvas, fmt));
      };
      img.src = dataUrl;
    });
  }

  function fitPad(dataUrl, w, h, bg, fmt) {
    return new Promise(function (resolve, reject) {
      var img = new Image();
      img.onerror = function () { reject(new Error('A picture could not be prepared for export.')); };
      img.onload = function () {
        var scale = Math.min(w / img.width, h / img.height);
        var dw = Math.max(1, Math.round(img.width * scale));
        var dh = Math.max(1, Math.round(img.height * scale));
        var canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        var ctx = canvas.getContext('2d');
        ctx.fillStyle = bg || PAPER;
        ctx.fillRect(0, 0, w, h);
        ctx.drawImage(img, Math.round((w - dw) / 2), Math.round((h - dh) / 2), dw, dh);
        resolve(canvasPicture(canvas, fmt));
      };
      img.src = dataUrl;
    });
  }

  function cropPng(dataUrl, w, h) {
    return new Promise(function (resolve, reject) {
      var img = new Image();
      img.onerror = function () { reject(new Error('A picture could not be prepared for export.')); };
      img.onload = function () {
        var scale = Math.max(w / img.width, h / img.height);
        var sw = w / scale, sh = h / scale;
        var canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        canvas.getContext('2d').drawImage(img, (img.width - sw) / 2, (img.height - sh) / 2, sw, sh, 0, 0, w, h);
        resolve(canvas.toDataURL('image/png'));
      };
      img.src = dataUrl;
    });
  }

  /* the neutral mark used when no page icon is uploaded */
  function defaultIconPng(size) {
    /* the There Is No Earth B mark, unless the project uploaded its own icon */
    var preset = window.CAMPAIGN_FAVICONS && window.CAMPAIGN_FAVICONS[String(size)];
    if (preset) return preset;
    var accent = /^#[0-9a-f]{6}$/i.test(state.campaign.accent || '') ? state.campaign.accent : '#2e4a79';
    var c = document.createElement('canvas');
    c.width = size;
    c.height = size;
    var x = c.getContext('2d');
    x.fillStyle = accent;
    x.fillRect(0, 0, size, size);
    var pad = Math.round(size * 0.22);
    var bar = Math.max(2, Math.round(size * 0.075));
    var w = size - pad * 2;
    x.fillStyle = '#f7f3ec';
    x.fillRect(pad, Math.round(size * 0.3), w, bar);
    x.fillRect(pad, Math.round(size * 0.47), w, bar);
    x.fillRect(pad, Math.round(size * 0.64), Math.round(w * 0.6), bar);
    return c.toDataURL('image/png');
  }

  function dataUrlToBytes(dataUrl) {
    var base64 = String(dataUrl).split(',')[1] || '';
    var bin = atob(base64);
    var out = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  }

  var SLOT_SIZES = { hero: [1600, 900], bg: [1600, 900], card: [720, 480], nlist: [1600, 1000], stage: [640, 640], compare: [1600, 1000], voice: [320, 320], toggle: [1600, 1000], logo: [512, 512], banner: [1600, 400], stake: [640, 360], video: [1280, 720] };
  /* The download writes each picture at twice the size the page lays it out at, so it stays sharp
     on a phone held at arm's length. The page still declares the layout size, so the picture is
     drawn where it always was and only the file behind it is finer. */
  var SLOT_SCALE = 2;
  function slotSize(size) { return [size[0] * SLOT_SCALE, size[1] * SLOT_SCALE]; }
  var PAPER = '#f7f3ec';

  function buildExportFiles() {
    var source = currentImages();
    /* a linked picture cannot be re-cut without reading a cross-origin copy, and it is already
       hosted, so the share tag points at it and no share.jpg is written */
    var shareSource = state.campaign.shareImage || (currentImages().hero || '');
    var shareIsLink = /^(https?:)?\/\//i.test(String(shareSource || ''));
    /* og:image has to be absolute, so a link written as //host/picture.png gets its scheme */
    var shareLinkOut = shareIsLink && String(shareSource).indexOf('//') === 0 ? 'https:' + shareSource : (shareIsLink ? shareSource : '');
    var keys = CS.imagesUsed(state);
    var voiceSizes = {};
    state.sections.forEach(function (sec) {
      if (sec.type !== 'voices') return;
      (sec.items || []).forEach(function (i, n) {
        /* a words-only card's picture is a small portrait; a video card's is its thumbnail */
        if (i.photo) {
          var words = i.mt === 'text' || i.mt === 'audio';
          voiceSizes['voice-' + (n + 1)] = words ? [400, 400] : (i.shape === 'tall' ? [540, 960] : [1280, 720]);
        }
      });
    });
    var linkedKeys = {};
    Object.keys(source).forEach(function (k) {
      if (/^(https?:)?\/\//i.test(String(source[k] || ''))) linkedKeys[k] = source[k];
    });
    var jobs = keys.filter(function (key) { return !linkedKeys[key]; }).map(function (key) {
      var size = voiceSizes[key] || SLOT_SIZES[key.split('-')[0]] || SLOT_SIZES.card;
      if (key === 'logo') {
        var logoSource = source['logo'] || CS.ORG_LOGO;
        return fitPad(logoSource, size[0], size[1], PAPER).then(function (out) { return { key: key, dataUrl: out }; });
      }
      /* the banner is not cut to a shape: it keeps its own proportions at the page's width */
      if (/^banner/.test(key)) return keepShape(source[key], 2400).then(function (out) { return { key: key, dataUrl: out }; });
      /* a stage picture and a video thumbnail are shown whole, so they are never cut to a slot: the
         file keeps whatever shape it has and is only scaled down when it is larger than the page uses */
      if (/^stage-/.test(key)) return keepShape(source[key], 1280).then(function (out) { return { key: key, dataUrl: out }; });
      if (/^video-/.test(key)) return keepShape(source[key], 2560).then(function (out) { return { key: key, dataUrl: out }; });
      var box = slotSize(size);
      return coverCrop(source[key], box[0], box[1]).then(function (out) { return { key: key, dataUrl: out }; });
    });
    /* the DP's picture is a file like every other picture: the page is served from the same place
       as its images folder, so the canvas draws it without tainting, and it no longer travels as
       text inside the page. A linked picture still cannot be drawn, so it is skipped. */
    var dpPhotos = [];
    state.sections.forEach(function (sec, n) {
      if (sec.hidden || sec.type !== 'dp') return;
      var v = String(sec.photo || '');
      if (!v || /^(https?:)?\/\//i.test(v)) return;
      dpPhotos.push({ key: 'dp-' + n, src: v });
    });
    dpPhotos.forEach(function (d) {
      jobs.push(coverCrop(d.src, 1080, 1080).then(function (out) { return { key: d.key, dataUrl: out }; }));
    });
    return Promise.all(jobs).then(function (prepared) {
      var imageMap = {}, imageFiles = {}, written = {};
      var files = [];
      /* a picture used twice is written once: the same bytes get the same file, and every field
         that holds it points at that one file */
      prepared.forEach(function (p) {
        var name = written[p.dataUrl];
        if (!name) {
          var ext = /^data:image\/webp/i.test(p.dataUrl) ? 'webp' : (/^data:image\/png/i.test(p.dataUrl) ? 'png' : 'jpg');
          name = 'images/' + p.key + '.' + ext;
          written[p.dataUrl] = name;
          files.push({ name: name, data: dataUrlToBytes(p.dataUrl) });
        }
        imageMap[p.key] = name;
        imageFiles[p.key] = name;
      });
      Object.keys(linkedKeys).forEach(function (k) { imageMap[k] = linkedKeys[k]; });
      var languages = CS.languageEntries(state);
      var site = CS.buildSite(state, { inline: false, language: languages[0].id, imageMap: imageMap, imageFiles: imageFiles, shareLink: shareLinkOut });
      files.unshift(
        { name: 'index.html', data: site.html },
        { name: 'style.css', data: site.css },
        { name: 'script.js', data: site.js },
        /* no README in the folder: its words live in the campaign Doc, and the folder is only
           the site. The font licence it used to carry is in the same Doc. */
        { name: 'campaign-project.json', data: JSON.stringify(state, null, 2) }
      );
      /* an uploaded mail or tweets page rides along at the root, so its own name resolves */
      (state.sections || []).forEach(function (sec) {
        if (!/^(actions|stepper)$/.test(sec.type || '')) return;
        (sec.items || []).forEach(function (row) {
          var name = CS.actionPageName(row);
          if (!name || !row.page) return;
          if (files.some(function (f) { return f.name === name; })) return;
          files.push({ name: name, data: String(row.page) });
        });
      });
      languages.slice(1).forEach(function (l) {
        var local = CS.buildSite(state, { inline:false, language:l.id, imageMap:imageMap, imageFiles:imageFiles, shareLink:shareLinkOut });
        files.push({name:l.folder + '/index.html', data:local.html});
      });
      CS.fontFiles(state).forEach(function (key) {
        var b64 = (window.CAMPAIGN_FONTS || {})[key];
        if (!b64) return;
        files.push({ name: 'fonts/' + key + '.woff2', data: dataUrlToBytes('data:font/woff2;base64,' + b64) });
      });
      var iconSource = state.campaign.favicon || '';
      /* two sizes: the tab's 32 and the 180 a phone puts on its home screen. The 512 was never
         used by anything but a manifest the page does not carry. */
      var iconJobs = [[32, 'favicon-32.png'], [180, 'apple-touch-icon.png']].map(function (pair) {
        var job = iconSource ? cropPng(iconSource, pair[0], pair[0]) : Promise.resolve(defaultIconPng(pair[0]));
        return job.then(function (dataUrl) { return { name: pair[1], data: dataUrlToBytes(dataUrl) }; });
      });
      var shareJob = shareSource && !shareIsLink
        ? coverCrop(shareSource, 1200, 630, 'jpeg').then(function (dataUrl) {
            return { name: 'images/share.jpg', data: dataUrlToBytes(dataUrl) };
          })
        : Promise.resolve(null);
      return Promise.all(iconJobs.concat([shareJob])).then(function (extra) {
        extra.forEach(function (f) { if (f) files.push(f); });
        return files;
      });
    });
  }

  /* ---------------- which files changed since the last download ----------------
     Every file in the zip is hashed, and the hashes are kept in this browser. The next download
     compares against them and names the files that differ, so an update is a few files rather
     than the whole folder. If anything about that comparison fails, it says so and recommends
     uploading everything: a wrong list would leave a half-updated site. */

  function fileBytes(file) {
    if (typeof file.data === 'string') return new TextEncoder().encode(file.data);
    return file.data;
  }

  function hexOf(buf) {
    var out = '';
    var view = new Uint8Array(buf);
    for (var i = 0; i < view.length; i++) out += ('00' + view[i].toString(16)).slice(-2);
    return out;
  }

  function hashFiles(files) {
    if (!(window.crypto && window.crypto.subtle && window.crypto.subtle.digest)) {
      return Promise.reject(new Error('This browser cannot hash files.'));
    }
    return Promise.all(files.map(function (f) {
      return window.crypto.subtle.digest('SHA-256', fileBytes(f)).then(function (buf) {
        return { name: f.name, hash: hexOf(buf) };
      });
    })).then(function (rows) {
      var map = {};
      rows.forEach(function (r) { map[r.name] = r.hash; });
      return map;
    });
  }

  function readManifest() {
    try {
      var raw = localStorage.getItem(MANIFEST_KEY);
      if (!raw) return null;
      var parsed = JSON.parse(raw);
      if (!parsed || typeof parsed.files !== 'object' || !parsed.files) return null;
      return parsed;
    } catch (e) {
      return null;
    }
  }

  function writeManifest(files) {
    try {
      localStorage.setItem(MANIFEST_KEY, JSON.stringify({ at: new Date().toISOString(), files: files }));
    } catch (e) { /* a browser that will not store it just means the next download is a first upload */ }
  }

  function changedSince(previous, now) {
    var changed = [], removed = [];
    Object.keys(now).forEach(function (name) {
      if (!Object.prototype.hasOwnProperty.call(previous, name) || previous[name] !== now[name]) changed.push(name);
    });
    Object.keys(previous).forEach(function (name) {
      if (!Object.prototype.hasOwnProperty.call(now, name)) removed.push(name);
    });
    return { changed: changed.sort(), removed: removed.sort() };
  }

  function showUploadNote(lines, tone) {
    var box = els.uploadNote;
    if (!box) return;
    box.className = 'upload-note' + (tone ? ' upload-note--' + tone : '');
    box.innerHTML = '<button type="button" class="upload-note__close" data-act="note-close" aria-label="Close">\u2715</button>' +
      lines.map(function (l) { return '<p class="upload-note__line">' + l + '</p>'; }).join('');
    box.hidden = false;
  }

  function noteForDownload(files) {
    return hashFiles(files).then(function (now) {
      var previous = readManifest();
      writeManifest(now);
      if (!previous) {
        /* nothing to say on a first download: the deploy note belongs in the handover, not here */
        return;
      }
      var diff = changedSince(previous.files, now);
      if (!diff.changed.length && !diff.removed.length) {
        showUploadNote(['<strong>Nothing changed</strong> since your last download. You do not need to upload anything.'], 'same');
        return;
      }
      var lines = [];
      if (diff.changed.length) {
        lines.push('<strong>Changed since your last download:</strong> ' + esc(diff.changed.join(', ')));
        lines.push('Replace just those files on GitHub. Everything else stays as it is.');
      }
      if (diff.removed.length) {
        lines.push('<strong>No longer in the site:</strong> ' + esc(diff.removed.join(', ')) + '. Delete those from GitHub, or they will stay online.');
      }
      showUploadNote(lines, 'changed');
    }).catch(function () {
      /* the honest failure: no list is better than a wrong one */
      showUploadNote(['<strong>It cannot tell which files changed.</strong> Upload the whole folder to be safe.'], 'unknown');
    });
  }

  function buildZip() {
    return buildExportFiles().then(function (files) {
      var bytes = window.MiniZip.create(files);
      return {
        blob: new Blob([bytes], { type: 'application/zip' }),
        filename: slug(state.campaign.name) + '-site.zip',
        size: bytes.length,
        fileCount: files.length,
        files: files
      };
    });
  }

  function download(blob, filename) {
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 4000);
  }

  function exportSite() {
    setStatus('Building the site…');
    buildZip().then(function (result) {
      download(result.blob, result.filename);
      var kb = Math.round(result.size / 1024);
      setStatus('Downloaded', 'saved');
      toast('Downloaded ' + result.filename + ' (' + kb + ' KB, ' + result.fileCount + ' files). Unzip it and open index.html.');
      if (result.files) noteForDownload(result.files);
    }).catch(function (err) {
      setStatus('Export failed', 'error');
      toast(err && err.message ? err.message : 'The site could not be built.');
    });
  }

  /* One file he can keep: the whole project as it stands, every section and every setting,
     hidden ones included. Load project reads it straight back. */
  function saveProject() {
    var name = slug(state.campaign && state.campaign.name) + '-project.json';
    try {
      download(new Blob([JSON.stringify(state, null, 2)], { type: 'application/json' }), name);
      setStatus('Project saved', 'saved');
      toast('Saved ' + name + '. Load project brings it back exactly as it is, hidden sections included.');
    } catch (err) {
      setStatus('Save failed', 'error');
      toast('The project file could not be saved.');
    }
  }

  function loadFail(err) {
    var msg = (err && err.message) || 'That file could not be loaded.';
    /* the toast sits behind the dialog's veil, so a failure while the dialog is open also goes on
       the line he is already looking at */
    try { if (loadIsOpen()) impNote(msg); } catch (e) { /* before the dialog exists */ }
    toast(msg);
    setStatus('Load failed', 'error');
  }

  /* A project file or an exported zip is a whole campaign, so it asks the same question a page
     does: replace the one that is open, or add its sections to it. Nothing changes until he says. */
  var pendingProject = null;
  /* a page from this version keeps its pictures as files beside it, so loading the page alone
     brings the words and the blocks but not the photos. The note is held until the load lands. */
  var pageImagesNote = false;
  /* set by the second, explicit yes that a photo-less page needs before it may replace a campaign */
  var photosLossOk = false;

  function askProject(text, name) {
    var parsed;
    try { parsed = JSON.parse(String(text)); }
    catch (e) { throw new Error('That file is not a project file. Load the project file or the zip that Download site gives you.'); }
    if (!isState(parsed)) throw new Error('That is not a campaign project file.');
    var skipped = dropUnknown(parsed);
    if (skipped) impNote('Read ' + (name || 'that project') + ': ' + skipped + (skipped === 1 ? ' block of a type this version does not know was skipped.' : ' blocks of a type this version does not know were skipped.'));
    var secs = (parsed.sections || []).filter(function (x) { return x && x.type !== 'header' && x.type !== 'footer'; });
    if (!secs.length || !state.sections.length) { applyProjectText(text); return; }
    pendingProject = { text: String(text) };
    if (!loadIsOpen()) openLoad();
    if (els.loadChoice) {
      els.loadChoice.hidden = false;
      if (els.loadQuestion) els.loadQuestion.textContent = 'Replace the campaign you have open with this project, or add its ' +
        secs.length + ' sections to it? Nothing has changed yet.';
    }
    impNote('Read ' + (name || 'that project') + ': ' + secs.length + ' sections. Choose replace or add.');
  }

  function applyProjectText(text) {
    var parsed;
    try { parsed = JSON.parse(String(text)); }
    catch (e) { throw new Error('That file is not a project file. Load the project file or the zip that Download site gives you.'); }
    if (!isState(parsed)) throw new Error('That is not a campaign project file.');
    var skipped = dropUnknown(parsed);
    state = normalize(parsed);
    collapsed = new WeakSet();
    foldedItems = {};
    editLang = primaryLang();
    collapseRest();
    renderForm();
    renderPreview();
    save();
    toast(skipped ? 'Project loaded. ' + skipped + (skipped === 1 ? ' block of a type this version does not know was skipped.' : ' blocks of a type this version does not know were skipped.') : 'Project loaded.');
    if (pageImagesNote) {
      toast('Project loaded. The pictures live in the images folder beside the page, so they are not in it: load the zip, or campaign-project.json from the zip, to keep the photos.');
      pageImagesNote = false;
    }
    setStatus('Project loaded', 'saved');
    closeLoad();
  }

  /* ---- reading a project out of the download zip ----
     Download site writes campaign-project.json next to index.html, so the zip
     the operator unzips is also the editable copy. The central directory lists
     every file with its offset, so the project comes out without unpacking the
     images or the fonts. */
  function zipIndex(buffer) {
    var view = new DataView(buffer);
    var end = -1;
    for (var i = buffer.byteLength - 22; i >= 0; i--) {
      if (view.getUint32(i, true) === 0x06054b50) { end = i; break; }
    }
    if (end < 0) throw new Error('That zip could not be read. Load the zip that Download site produced.');
    var count = view.getUint16(end + 10, true);
    var at = view.getUint32(end + 16, true);
    var names = new TextDecoder('utf-8');
    var list = [];
    for (var n = 0; n < count; n++) {
      if (at + 46 > buffer.byteLength || view.getUint32(at, true) !== 0x02014b50) break;
      var nameLen = view.getUint16(at + 28, true);
      var extraLen = view.getUint16(at + 30, true);
      var commentLen = view.getUint16(at + 32, true);
      var localAt = view.getUint32(at + 42, true);
      list.push({
        name: names.decode(new Uint8Array(buffer, at + 46, nameLen)),
        method: view.getUint16(at + 10, true),
        size: view.getUint32(at + 20, true),
        start: localAt + 30 + view.getUint16(localAt + 26, true) + view.getUint16(localAt + 28, true)
      });
      at += 46 + nameLen + extraLen + commentLen;
    }
    return list;
  }

  /* stored entries come out as they are; a zip that has been repacked with
     compression is inflated by the browser itself */
  function zipBytes(buffer, entry) {
    var raw = new Uint8Array(buffer, entry.start, entry.size);
    if (entry.method === 0) return Promise.resolve(raw);
    if (entry.method !== 8 || typeof DecompressionStream === 'undefined') {
      return Promise.reject(new Error('That zip is packed in a way this browser cannot open. Unzip it and load campaign-project.json instead.'));
    }
    var stream = new Blob([raw]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
    return new Response(stream).arrayBuffer().then(function (buf) { return new Uint8Array(buf); });
  }

  function bytesToDataUrl(bytes, mime) {
    var parts = [];
    for (var i = 0; i < bytes.length; i += 0x8000) {
      parts.push(String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000)));
    }
    return 'data:' + mime + ';base64,' + btoa(parts.join(''));
  }

  function loadProjectZip(buffer) {
    var list;
    try { list = zipIndex(buffer); } catch (err) { loadFail(err); return; }
    var entry = null;
    list.forEach(function (e) {
      if (!entry && /(^|\/)campaign-project\.json$/.test(e.name)) entry = e;
    });
    if (!entry) {
      loadFail(new Error('That zip has no campaign-project.json in it. Load the zip that Download site produced, or a project .json.'));
      return;
    }
    zipBytes(buffer, entry)
      .then(function (bytes) {
        askProject(new TextDecoder('utf-8').decode(bytes), 'that zip');
      })
      .then(function () { schedulePreview(); })
      .catch(loadFail);
  }

  /* the page carries its own editable copy in a script block, so a downloaded page opens again */
  function projectFromPage(text) {
    var m = /<script[^>]*id=["']campaign-project["'][^>]*>([\s\S]*?)<\/script>/i.exec(String(text || ''));
    return m ? m[1] : '';
  }

  function loadProjectFile(file) {
    if (!file) return;
    pageImagesNote = false;
    photosLossOk = false;
    var name = String(file.name || '').toLowerCase();
    if (/\.html?$/.test(name)) {
      var hr = new FileReader();
      hr.onerror = function () { loadFail(new Error('That page could not be read.')); };
      hr.onload = function () {
        var inner = projectFromPage(hr.result);
        /* a page this editor downloaded carries its own campaign, and that is loaded as it always
           was. Any other page is read into blocks instead, so one button takes both. */
        if (!inner) { importHtml(hr.result); return; }
        /* a page from this version keeps its pictures as files beside it, not inside the page */
        var filesOnly = false;
        try { filesOnly = !!(JSON.parse(inner).imagesInFiles); } catch (e) { filesOnly = false; }
        pageImagesNote = filesOnly;
        try { askProject(inner, 'that page'); } catch (err) { loadFail(err); return; }
      };
      hr.readAsText(file);
      return;
    }
    if (/\.zip$/.test(name)) {
      var zr = new FileReader();
      zr.onerror = function () { loadFail(new Error('That zip could not be read.')); };
      zr.onload = function () { loadProjectZip(zr.result); };
      zr.readAsArrayBuffer(file);
      return;
    }
    var reader = new FileReader();
    reader.onerror = function () { loadFail(new Error('That file could not be read.')); };
    reader.onload = function () {
      try { askProject(reader.result, 'that project'); } catch (err) { loadFail(err); }
    };
    reader.readAsText(file);
  }

  /* ---- dropping a project file ----
     Works on the Load project button and on the preview itself, where the drop
     lands inside the frame's own document. Only file drags are taken, so the
     section and card drags keep working. */
  function hasFiles(ev) {
    var dt = ev.dataTransfer;
    if (!dt) return false;
    if (dt.types && typeof dt.types.length === 'number') {
      for (var i = 0; i < dt.types.length; i++) if (dt.types[i] === 'Files') return true;
    }
    return !!(dt.files && dt.files.length);
  }

  function wireProjectDrop(el, overClass) {
    if (!el || !el.addEventListener) return;
    el.addEventListener('dragover', function (ev) {
      if (!hasFiles(ev)) return;
      ev.preventDefault();
      try { ev.dataTransfer.dropEffect = 'copy'; } catch (e) { /* ignore */ }
      el.classList.add(overClass);
    });
    el.addEventListener('dragleave', function (ev) {
      if (ev.relatedTarget && el.contains && el.contains(ev.relatedTarget)) return;
      el.classList.remove(overClass);
    });
    el.addEventListener('drop', function (ev) {
      if (!hasFiles(ev)) return;
      ev.preventDefault();
      el.classList.remove(overClass);
      var file = ev.dataTransfer.files && ev.dataTransfer.files[0];
      if (file) loadProjectFile(file);
    });
  }

  /* ---------------- drag and drop ---------------- */

  /* the build this file came out of. It is written into the zip when the build is made, so a
     screenshot can say which build it is instead of it being a guess. */
  var BUILD_ID = '20261230n-2229';

  var dragFrom = null;

  function clearDropMarks() {
    var marked = els.sections.querySelectorAll('.is-drop-before,.is-drop-after');
    for (var i = 0; i < marked.length; i++) marked[i].classList.remove('is-drop-before', 'is-drop-after');
  }

  /* ---------------- dragging in the panel ---------------- */

  var dragCtx = null;
  var libDragMoved = false;

  /* The panel that actually scrolls is #editor, not the form inside it: scrolling the form
     moved nothing, so a drag could never reach a row that was off screen and the drop
     landed at the end of the page. Find the real scroller instead of naming one. */
  function panelScroller() {
    var el = document.querySelector('.panel--form') || document.getElementById('form');
    while (el && el !== document.body) {
      var cs = window.getComputedStyle(el);
      if ((cs.overflowY === 'auto' || cs.overflowY === 'scroll') && el.scrollHeight > el.clientHeight + 4) return el;
      el = el.parentElement;
    }
    return document.getElementById('editor');
  }

  function clearDropMarks() {
    var marked = els.sections.querySelectorAll('.is-drop-before,.is-drop-after');
    for (var i = 0; i < marked.length; i++) marked[i].classList.remove('is-drop-before', 'is-drop-after');
    var items = els.sections.querySelectorAll('.item.is-drop-before,.item.is-drop-after');
    for (var j = 0; j < items.length; j++) items[j].classList.remove('is-drop-before', 'is-drop-after');
  }

  /* rows stacked down the page drop by height; a grid laid out across drops by width */
  function dropAxis(nodes) {
    if (nodes.length < 2) return 'y';
    var a = nodes[0].getBoundingClientRect();
    var b = nodes[1].getBoundingClientRect();
    return (Math.abs(a.top - b.top) < 4 && Math.abs(a.left - b.left) > 4) ? 'x' : 'y';
  }

  function dropTargetFromPoint(x, y, nodes) {
    if (!nodes.length) return null;
    var axis = dropAxis(nodes);
    var p = axis === 'x' ? x : y;
    var best = null;
    for (var i = 0; i < nodes.length; i++) {
      var box = nodes[i].getBoundingClientRect();
      var mid = axis === 'x' ? box.left + box.width / 2 : box.top + box.height / 2;
      if (p < mid) return { node: nodes[i], after: false };
      best = { node: nodes[i], after: true };
    }
    return best;
  }

  function dropTargetFromY(y, nodes) { return dropTargetFromPoint(0, y, nodes); }

  /* Where a card dragged out of the library would land. The page itself answers when the pointer is
     over it, and the panel rows answer when it is over them, so a drop between two blocks goes
     between them wherever he lets go rather than falling to the end of the campaign. */
  function libDropSpot(clientX, clientY) {
    var frame = els.preview;
    var fr = frame ? frame.getBoundingClientRect() : null;
    if (fr && clientX >= fr.left && clientX <= fr.right && clientY >= fr.top && clientY <= fr.bottom) {
      var doc = null;
      try { doc = frame.contentDocument; } catch (e) { doc = null; }
      var secs = doc ? Array.prototype.slice.call(doc.querySelectorAll('section[data-ce]')) : [];
      for (var i = 0; i < secs.length; i++) {
        var box = secs[i].getBoundingClientRect();
        var top = fr.top + box.top, bottom = fr.top + box.bottom;
        if (clientY < top) return { si: Number(secs[i].dataset.ce), after: false, lineY: top, box: fr };
        if (clientY < bottom) {
          var after = clientY > (top + bottom) / 2;
          return { si: Number(secs[i].dataset.ce), after: after, lineY: after ? bottom : top, box: fr };
        }
      }
      var last = secs.length ? secs[secs.length - 1] : null;
      var bottomY = last ? fr.top + last.getBoundingClientRect().bottom : fr.top + 4;
      return { si: last ? Number(last.dataset.ce) : state.sections.length - 1, after: true, lineY: bottomY, box: fr };
    }
    var nodes = els.sections.querySelectorAll('li.sec');
    var target = dropTargetFromY(clientY, nodes);
    if (!target) return { si: state.sections.length - 1, after: true, lineY: null, box: null };
    var rowBox = target.node.getBoundingClientRect();
    return { si: Number(target.node.dataset.si), after: target.after, lineY: target.after ? rowBox.bottom : rowBox.top, box: rowBox };
  }

  /* a line where the block will land, shown while the card is still being dragged */
  var libLine = null;
  function showLibLine(spot) {
    if (!spot || !spot.lineY) { hideLibLine(); return; }
    if (!libLine) {
      libLine = document.createElement('div');
      libLine.className = 'lib-drop-line';
      document.body.appendChild(libLine);
    }
    var box = spot.box || { left: 0, width: window.innerWidth };
    libLine.style.top = Math.round(spot.lineY - 1) + 'px';
    libLine.style.left = Math.round(box.left) + 'px';
    libLine.style.width = Math.round(box.width) + 'px';
    libLine.hidden = false;
  }
  function hideLibLine() {
    if (libLine) { libLine.hidden = true; }
  }

  /* the index a drop lands on, with the one rule that matters: nothing goes above the header */
  function libInsertAt(spot) {
    var at = spot ? spot.si + (spot.after ? 1 : 0) : state.sections.length;
    if (at < 0) at = 0;
    if (at > state.sections.length) at = state.sections.length;
    if (state.sections[0] && state.sections[0].type === 'header' && at === 0) at = 1;
    return at;
  }

  function beginPointerDrag(e, handle, spec) {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    if (spec.ignore && spec.ignore(e)) return;
    e.preventDefault();
    var startY = e.clientY;
    var started = false;
    var scroller = panelScroller();
    try { handle.setPointerCapture(e.pointerId); } catch (err) { /* not fatal */ }

    function onMove(ev) {
      if (!started) {
        if (Math.abs(ev.clientY - startY) < 5) return;
        started = true;
        document.body.classList.add('is-dragging');
        if (spec.onStart) spec.onStart();
      }
      if (scroller) {
        var sr = scroller.getBoundingClientRect();
        if (ev.clientY < sr.top + 64) scroller.scrollTop -= 16;
        else if (ev.clientY > sr.bottom - 64) scroller.scrollTop += 16;
      }
      if (spec.onMove) spec.onMove(ev);
    }
    function finish(ev, cancelled) {
      handle.removeEventListener('pointermove', onMove);
      handle.removeEventListener('pointerup', onUp);
      handle.removeEventListener('pointercancel', onCancel);
      document.body.classList.remove('is-dragging');
      if (!started) { if (spec.onCancel) spec.onCancel(); return; }
      if (cancelled) { if (spec.onCancel) spec.onCancel(); return; }
      if (spec.onDrop) spec.onDrop(ev);
    }
    function onUp(ev) { finish(ev, false); }
    function onCancel(ev) { finish(ev, true); }
    handle.addEventListener('pointermove', onMove);
    handle.addEventListener('pointerup', onUp);
    handle.addEventListener('pointercancel', onCancel);
  }

  /* Dragging a section down the list. The row follows the pointer on a transform, the rows it
     passes slide out of the way on their own transforms, and a dashed space opens where it will
     land. Nothing is rebuilt and nothing reflows while the hand is down, so the row stays under
     the pointer instead of being redrawn a hundred times. */
  function startSectionDrag(e, handle) {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    var li = handle.closest('li.sec');
    if (!li) return;
    e.preventDefault();
    var list = els.sections;
    var scroller = panelScroller();
    var startY = e.clientY;
    var startScroll = scroller ? scroller.scrollTop : 0;
    var pointerY = e.clientY;
    var rows = [], heights = [], gap = 0, from = 0, k = 0;
    var live = false, started = false, aborted = false, raf = 0, lastPickY = -1, gapEl = null;
    try { handle.setPointerCapture(e.pointerId); } catch (err) { /* not fatal */ }

    function measure() {
      rows = Array.prototype.slice.call(list.querySelectorAll('li.sec'));
      from = rows.indexOf(li);
      heights = rows.map(function (r) { return r.offsetHeight; });
      var cs = window.getComputedStyle(list);
      var rg = parseFloat(cs.rowGap || cs.gap || '0');
      gap = isFinite(rg) ? rg : 0;
      k = from;
    }

    /* where every row sits once the row has been lifted out and put back at k */
    function orderAt() {
      var order = [];
      for (var i = 0; i < rows.length; i++) if (i !== from) order.push(i);
      order.splice(k, 0, from);
      return order;
    }
    function topsOf(order) {
      var tops = [], y = 0;
      for (var i = 0; i < order.length; i++) { tops[order[i]] = y; y += heights[order[i]] + gap; }
      return tops;
    }

    function paint() {
      if (!rows.length) return;
      var topsNew = topsOf(orderAt());
      var y = 0, topsOld = [];
      for (var i = 0; i < rows.length; i++) { topsOld[i] = y; y += heights[i] + gap; }
      for (var j = 0; j < rows.length; j++) {
        if (j === from) continue;
        var d = Math.round(topsNew[j] - topsOld[j]);
        rows[j].style.transform = d ? 'translateY(' + d + 'px)' : '';
      }
      /* the row itself stays under the pointer, and keeps doing so while the panel scrolls */
      var dy = Math.round(pointerY - startY + (scroller ? scroller.scrollTop - startScroll : 0));
      li.style.transform = dy ? 'translateY(' + dy + 'px)' : '';
      if (gapEl) {
        gapEl.style.height = heights[from] + 'px';
        gapEl.style.top = Math.round(topsNew[from]) + 'px';
      }
    }

    /* the landing place, read off the rows as they are drawn now. The threshold sits just past
       each row's top edge rather than at its middle: an open section can be forty times taller
       than a closed one, and its middle is a place the pointer cannot reach without holding at
       the edge of the panel and waiting for the scroll. The height that counts is capped, so a
       tall block is passed as easily as a short one. */
    function pick() {
      var others = [];
      for (var i = 0; i < rows.length; i++) if (i !== from) others.push(i);
      var next = 0;
      for (var j = 0; j < others.length; j++) {
        var b = rows[others[j]].getBoundingClientRect();
        if (pointerY > b.top + Math.min(b.height, 120) / 2) next = j + 1;
        else break;
      }
      /* the header is the top of the page: nothing goes above it */
      var first = state.sections[0];
      if (first && first.type === 'header' && rows[0] !== li && next < 1) next = 1;
      return next;
    }

    function tick() {
      if (!live) return;
      if (scroller) {
        var sr = scroller.getBoundingClientRect();
        var edge = 90, speed = 0;
        if (pointerY < sr.top + edge) speed = -Math.min(26, Math.ceil((sr.top + edge - pointerY) / 4));
        else if (pointerY > sr.bottom - edge) speed = Math.min(26, Math.ceil((pointerY - (sr.bottom - edge)) / 4));
        if (speed) {
          var before = scroller.scrollTop;
          scroller.scrollTop = before + speed;
          if (scroller.scrollTop !== before) { var n = pick(); if (n !== k) k = n; }
        }
      }
      paint();
      raf = requestAnimationFrame(tick);
    }

    function start() {
      started = true;
      live = true;
      document.body.classList.add('is-dragging');
      measure();
      list.classList.add('is-reordering');
      li.classList.add('is-lift');
      gapEl = document.createElement('div');
      gapEl.className = 'sec-gap';
      gapEl.setAttribute('aria-hidden', 'true');
      list.appendChild(gapEl);
      paint();
      raf = requestAnimationFrame(tick);
    }

    function cleanUp() {
      live = false;
      cancelAnimationFrame(raf);
      document.body.classList.remove('is-dragging');
      list.classList.remove('is-reordering');
      li.classList.remove('is-lift');
      li.style.transform = '';
      for (var i = 0; i < rows.length; i++) rows[i].style.transform = '';
      if (gapEl) { gapEl.parentNode && gapEl.parentNode.removeChild(gapEl); gapEl = null; }
    }

    /* a redraw of the panel replaces every row, including the one in his hand. The drag cannot
       go on meaning anything then, so it stops cleanly instead of dropping the section at the
       bottom of the page and leaving the editor in the dragging state. */
    function lost() {
      return !list.contains(li);
    }
    function remeasure() {
      heights = rows.map(function (r) { return r.offsetHeight; });
      var cs = window.getComputedStyle(list);
      var rg = parseFloat(cs.rowGap || cs.gap || '0');
      gap = isFinite(rg) ? rg : 0;
    }

    function onMove(ev) {
      pointerY = ev.clientY;
      if (lost()) {
        aborted = true;
        stop();
        cleanUp();
        return;
      }
      if (!started) {
        if (Math.abs(pointerY - startY) < 5) return;
        start();
      }
      /* a section may open or close while the hand is down, so the heights are read again */
      remeasure();
      if (Math.abs(pointerY - lastPickY) >= 4) {
        lastPickY = pointerY;
        var n = pick();
        if (n !== k) k = n;
      }
      paint();
    }
    /* the listeners sit on the document, not on the handle: the handle belongs to a row that a
       redraw can take away, and then the release would never arrive and the drag would hang */
    function stop() {
      document.removeEventListener('pointermove', onMove);
      document.removeEventListener('pointerup', onUp);
      document.removeEventListener('pointercancel', onCancel);
    }
    function onUp() {
      stop();
      var wasStarted = started, to = k, startFrom = from;
      cleanUp();
      if (!wasStarted || aborted) return;
      /* the landing index counts the row as lifted out; moveSection counts it in place */
      moveSection(startFrom, to > startFrom ? to + 1 : to, 'Move section');
    }
    function onCancel() {
      stop();
      cleanUp();
    }
    document.addEventListener('pointermove', onMove);
    document.addEventListener('pointerup', onUp);
    document.addEventListener('pointercancel', onCancel);
  }

  els.sections.addEventListener('pointerdown', function (e) {
    var secHandle = e.target.closest('.sec__handle');
    if (secHandle) {
      startSectionDrag(e, secHandle);
      return;
    }

    var itemHandle = e.target.closest('.item__handle');
    if (itemHandle) {
      var itemEl = itemHandle.closest('.item');
      var wrap = itemEl && itemEl.parentElement;
      var secEl = itemEl && itemEl.closest('li.sec');
      if (!itemEl || !wrap || !secEl) return;
      var si = Number(secEl.dataset.si);
      var fromItem = Number(itemEl.dataset.ii);
      beginPointerDrag(e, itemHandle, {
        onStart: function () { itemEl.classList.add('is-dragging'); },
        onMove: function (ev) {
          var rows = wrap.querySelectorAll('.item');
          for (var i = 0; i < rows.length; i++) rows[i].classList.remove('is-drop-before', 'is-drop-after');
          var target = dropTargetFromPoint(ev.clientX, ev.clientY, rows);
          if (target && target.node !== itemEl) target.node.classList.add(target.after ? 'is-drop-after' : 'is-drop-before');
        },
        onDrop: function (ev) {
          itemEl.classList.remove('is-dragging');
          var rows = wrap.querySelectorAll('.item');
          var target = dropTargetFromPoint(ev.clientX, ev.clientY, rows);
          for (var i = 0; i < rows.length; i++) rows[i].classList.remove('is-drop-before', 'is-drop-after');
          if (!target) return;
          var to = Number(target.node.dataset.ii);
          moveItem(si, fromItem, to + (target.after ? 1 : 0), 'Reorder items');
        },
        onCancel: function () {
          itemEl.classList.remove('is-dragging');
          clearDropMarks();
        }
      });
    }
  });

  /* ---------------- scrolling a list never activates it --------------
     On a phone these lists are scrolled with a finger, and a finger that travels across a row
     means "move the list", not "pick that row". The guard hangs on the list itself, not on the
     rows, so it holds for whatever the list renders - tall rows today, small cards tomorrow.
     A row opens only on a real tap: down and up within 10px of each other, on the same row,
     with the list not scrolled in between. One tap still opens once. */
  var TAP_SLOP = 10;

  function guardListTaps(list) {
    if (!list || list.getAttribute('data-tap-guard')) return;
    list.setAttribute('data-tap-guard', '1');
    var downX = 0, downY = 0, downScroll = 0, downTarget = null;
    var tracking = false, moved = false, movedAtUp = false;

    /* whatever actually scrolls this list: its own box, or the page */
    function scrollerOf() {
      var el = list;
      while (el && el !== document.body) {
        var cs = window.getComputedStyle(el);
        if ((cs.overflowY === 'auto' || cs.overflowY === 'scroll') && el.scrollHeight > el.clientHeight + 2) return el;
        el = el.parentElement;
      }
      return document.scrollingElement || document.documentElement;
    }

    list.addEventListener('pointerdown', function (e) {
      /* a mouse keeps exactly the behaviour it had: a click is a click. The guard is for a
         finger, where the browser reports a tap and a scroll the same way */
      if (e.pointerType === 'mouse') { tracking = false; movedAtUp = false; return; }
      if (e.button !== 0) { tracking = false; movedAtUp = false; return; }
      tracking = true;
      moved = false;
      movedAtUp = false;
      downX = e.clientX;
      downY = e.clientY;
      downTarget = e.target;
      downScroll = scrollerOf().scrollTop;
    }, true);

    list.addEventListener('pointermove', function (e) {
      if (!tracking) return;
      if (Math.abs(e.clientX - downX) > TAP_SLOP || Math.abs(e.clientY - downY) > TAP_SLOP) moved = true;
    }, true);

    /* the release ends the gesture: the list having scrolled is a move even when the finger
       barely travelled, and the click that follows such a gesture is the accident to stop */
    function release() {
      if (!tracking) return;
      tracking = false;
      if (!moved && Math.abs(scrollerOf().scrollTop - downScroll) > 2) moved = true;
      movedAtUp = moved;
    }
    list.addEventListener('pointerup', release, true);
    list.addEventListener('pointercancel', function () { if (tracking) { moved = true; release(); } }, true);

    list.addEventListener('click', function (e) {
      if (!movedAtUp) return;
      movedAtUp = false;
      e.preventDefault();
      e.stopPropagation();
      if (e.stopImmediatePropagation) e.stopImmediatePropagation();
    }, true);
  }

  /* ---------------- palette ---------------- */

  /* A click has no drop position, so it goes right after the block that is open in the
     panel: adding to the part you are working on, not at the bottom of the page. With
     nothing open it goes before the footer, never past it. */
  function addAtForClick(type) {
    if (type === 'header') return 0;
    var secs = state.sections || [];
    var lastOpen = -1;
    secs.forEach(function (s, i) { if (!collapsed.has(s)) lastOpen = i; });
    var at;
    if (lastOpen >= 0) at = lastOpen + 1;
    else {
      var footerAt = -1;
      secs.forEach(function (s, i) { if (s.type === 'footer') footerAt = i; });
      at = footerAt >= 0 ? footerAt : secs.length;
    }
    /* the closing ask stays the last thing on the page: a block added at the very end lands above
       it, so a page built one block at a time does not end up with its button in the middle */
    if (at >= secs.length) {
      while (at > 0 && (secs[at - 1].type === 'cta' || secs[at - 1].type === 'footer')) at--;
    }
    return at;
  }

  function addSection(type, at, layout) {
    /* one page has one header and it is always the first thing on it, so it is never added */
    if (type === 'header' || type === 'footer') return null;
    var fresh = CS.newSection(type);
    if (!fresh) return null;
    /* the library card that was clicked decides the shape the block starts in.
       A block whose blank copy has no layout yet still takes one: actions starts in rows. */
    if (layout) fresh.layout = layout;
    /* the header belongs at the top of the page; the footer at the end */
    if ((at === undefined || at === null) && type === 'header') at = 0;
    if (at === undefined || at === null || at > state.sections.length) at = state.sections.length;
    /* nothing goes above the header, however the block was added */
    if (at === 0 && state.sections[0] && state.sections[0].type === 'header') at = 1;
    state.sections.splice(at, 0, fresh);
    afterStructureChange('Add section');
    return fresh;
  }

  els.palette.addEventListener('click', function (e) {
    var btn = e.target.closest('button[data-add]');
    if (!btn) return;
    if (libDragMoved) { libDragMoved = false; return; }
    var fresh = addSection(btn.dataset.add, addAtForClick(btn.dataset.add), btn.dataset.layout);
    if (!fresh) return;
    var idx = state.sections.indexOf(fresh);
    /* the new block is opened, the panel is brought to it and the preview is scrolled to it, so
       adding always shows something even on a page long enough to take a moment to redraw */
    jumpToPanel(idx);
    /* the page redraws after the block is added and the redraw can take the focus, so the hand is
       put in the new block's first field once that has settled, and only if nothing else was
       clicked in the meantime */
    if (window.innerWidth > 900) {
      /* the preview is written into its frame right after the block is added, and that write can
         take the focus back, so the hand is put in place until it stays there */
      var focusTries = 0;
      (function settleFocus() {
        var a = document.activeElement;
        if (a && a !== document.body && !(a.closest && a.closest('#palette, .palette'))) return;
        focusFirstField(idx);
        a = document.activeElement;
        if (a && a !== document.body) return;
        if (++focusTries < 8) setTimeout(settleFocus, 150);
      })();
    }
    var after = state.sections[idx + 1];
    var where = fresh.type === 'header' ? 'at the top of the page.'
      : (idx === state.sections.length - 1 ? 'at the end of the page.'
      : (after && after.type === 'cta' ? 'above the closing block.' : 'under the block you had open.'));
    toast(sectionName(fresh, CS.SECTION_LABELS[fresh.type]) + ' section added ' + where);
  });

  /* drag a library card into the page to land it exactly where it should go */
  els.palette.addEventListener('pointerdown', function (e) {
    var card = e.target.closest('button[data-add]');
    if (!card) return;
    /* a finger that travels on a phone is scrolling the library, not carrying a card into the
       page: dragging a card into place stays a mouse gesture, and a tap is what adds on a phone */
    if (e.pointerType === 'touch') return;
    var type = card.dataset.add;
    var variant = card.dataset.layout;
    var ghost = null;
    beginPointerDrag(e, card, {
      onStart: function () {
        libDragMoved = true;
        ghost = document.createElement('div');
        ghost.className = 'lib-ghost';
        ghost.textContent = variantName(type, variant) || CS.SECTION_LABELS[type];
        document.body.appendChild(ghost);
        document.body.classList.add('is-lib-drag');
      },
      onMove: function (ev) {
        if (ghost) { ghost.style.left = ev.clientX + 'px'; ghost.style.top = ev.clientY + 'px'; }
        clearDropMarks();
        var spot = libDropSpot(ev.clientX, ev.clientY);
        showLibLine(spot);
        var nodes = els.sections.querySelectorAll('li.sec');
        var row = nodes[spot.si];
        if (row && spot.box && spot.box.width === row.getBoundingClientRect().width) row.classList.add(spot.after ? 'is-drop-after' : 'is-drop-before');
      },
      onDrop: function (ev) {
        if (ghost) ghost.remove();
        document.body.classList.remove('is-lib-drag');
        var spot = libDropSpot(ev.clientX, ev.clientY);
        clearDropMarks();
        hideLibLine();
        var at = libInsertAt(spot);
        var fresh = addSection(type, at, variant);
        if (fresh) {
          /* a block dropped in from the library opens in the panel like one added by a click */
          var dropped = state.sections.indexOf(fresh);
          jumpToPanel(dropped);
          toast((variantName(type, variant) || CS.SECTION_LABELS[type]) + ' added where you dropped it.');
        }
        setTimeout(function () { libDragMoved = false; }, 60);
      },
      onCancel: function () {
        if (ghost) ghost.remove();
        document.body.classList.remove('is-lib-drag');
        clearDropMarks();
        hideLibLine();
        libDragMoved = false;
      }
    });
  });

  /* ---------------- languages ---------------- */

  function setEditLanguage(id) {
    if (state.languages.indexOf(id) < 0) return;
    endInline(true);
    editLang = id;
    renderForm(); renderPreview();
  }

  function addLang() {
    var input = document.getElementById('lang-new');
    var name = input ? input.value.trim() : '';
    if (!name) { toast('Type a language name first.'); return; }
    if (CS.languageEntries(state).some(function (d) { return d.name.toLowerCase() === name.toLowerCase(); })) { toast('That language is already in the list.'); return; }
    var id = name;
    if (state.languages.indexOf(id) >= 0 || /^(?:__proto__|prototype|constructor)$/.test(id)) id = 'language-' + Date.now();
    state.languages.push(id);
    var entry = CS.languageEntries(state).find(function (d) { return d.id === id; });
    state.languageDetails.push({id:id, name:name, short:entry.short, folder:entry.folder});
    editLang = id;
    afterStructureChange('Add a language');
    toast('Added ' + name + '. Its text follows the default until you edit it.');
  }

  function removeLang(id) {
    if (state.languages.length < 2 || id === primaryLang()) return;
    if (!window.confirm('Remove ' + languageName(id) + ' and the text edited in it?')) return;
    state.languages = state.languages.filter(function (l) { return l !== id; });
    state.languageDetails = state.languageDetails.filter(function (d) { return d.id !== id; });
    if (state.localeMeta) delete state.localeMeta[id];
    LOCAL_CAMPAIGN.forEach(function(k) { if (state.campaign.tr && state.campaign.tr[k]) delete state.campaign.tr[k][id]; });
    state.sections.forEach(function (s) {
      Object.keys(s.tr || {}).forEach(function (k) { if (s.tr[k]) delete s.tr[k][id]; });
    });
    if (editLang === id) editLang = primaryLang();
    afterStructureChange('Remove a language');
  }

  function promoteLanguage(id) {
    var old = primaryLang();
    if (id === old || state.languages.indexOf(id) < 0) return;
    if (!window.confirm('Publish ' + languageName(id) + ' at the root URL instead of ' + languageName(old) + '?')) return;
    function promote(host, field, tableOwner, path, fallback) {
      var tr = tableOwner.tr || (tableOwner.tr = {}), set = tr[path] || (tr[path] = {});
      var before = owns(host,field) ? host[field] : (fallback || '');
      if (owns(set,id)) { host[field]=set[id]; delete set[id]; }
      set[old]=before;
    }
    LOCAL_CAMPAIGN.forEach(function(k) { promote(state.campaign,k,state.campaign,k); });
    state.sections.forEach(function (sec) {
      var spec = SCHEMA[sec.type];
      function swap(host, path, f) {
        if (isTranslatable(f)) promote(host,f.k,sec,path);
        if (f.type === 'image') {
          host.alts = host.alts || {};
          var prefix = path.slice(0, path.length - f.k.length);
          promote(host.alts,f.k,sec,prefix+'alts.'+f.k);
        }
        if (f.type === 'photos') {
          sec.photoAlts = sec.photoAlts || [];
          heroPhotosOf(sec).forEach(function (_,n) { promote(sec.photoAlts,n,sec,'photoAlts.'+n,n === 0 ? sec.alt : ''); });
        }
      }
      secFields(spec).forEach(function (f) { swap(sec, f.k, f); });
      [spec.list,spec.list2].filter(Boolean).forEach(function (specList) {
        (sec[specList.k] || []).forEach(function (row, n) {
          specList.fields.forEach(function (f) { swap(row,specList.k + '.' + n + '.' + f.k,f); });
        });
      });
    });
    state.languages = [id].concat(state.languages.filter(function (l) { return l !== id; }));
    editLang = id;
    afterStructureChange('Change the default language');
  }

  var themeHost = document.getElementById('themes');
  if (themeHost) {
    /* the picker, the hex box and the offered shade live just after the swatch row, so both
       listeners sit on the field that holds the row, not on the row itself */
    var themeField = themeHost.parentNode;
    themeField.addEventListener('click', function (e) {
      var apply = e.target.closest('[data-theme-apply]');
      if (apply) { applyTheme(apply.getAttribute('data-theme-apply')); return; }
      var sw = e.target.closest('[data-theme-accent]');
      if (sw) { setAccent(sw.getAttribute('data-theme-accent')); return; }
      var use = e.target.closest('[data-accent-use]');
      if (use) { setCustomAccent(use.getAttribute('data-accent-use')); return; }
    });
    /* the colour picker and the hex box write the same value, and the last custom colour is kept
       so the Custom card still has his colour when he comes back to it */
    themeField.addEventListener('input', function (e) {
      var t = e.target;
      if (!t || !t.id) return;
      if (t.id === 'c-accent-pick') { setCustomAccent(t.value); return; }
      if (t.id === 'c-accent-hex') {
        var v = String(t.value).trim().toLowerCase();
        if (/^#[0-9a-f]{3}$/.test(v)) v = '#' + v[1] + v[1] + v[2] + v[2] + v[3] + v[3];
        if (!/^#[0-9a-f]{6}$/.test(v)) return;
        setCustomAccent(v);
      }
    });
  }

  function setCustomAccent(hex) {
    state.campaign.customOn = true;
    state.campaign.customAccent = hex;
    setAccent(hex);
    /* the swatch row carries the warning and the offered shade, so it is redrawn with the value */
    var hexBox = document.getElementById('c-accent-hex');
    var pick = document.getElementById('c-accent-pick');
    if (hexBox && document.activeElement === hexBox) {
      var caret = hexBox.selectionStart;
      renderThemes();
      var again = document.getElementById('c-accent-hex');
      if (again) { again.focus(); try { again.setSelectionRange(caret, caret); } catch (e) {} }
    } else {
      renderThemes();
      if (pick) { var p2 = document.getElementById('c-accent-pick'); if (p2) p2.value = hex; }
    }
  }

  if (els.accentHex && els.accentHex.tagName === 'INPUT') {
    els.accentHex.addEventListener('input', function () {
      var v = els.accentHex.value.trim();
      if (/^#[0-9a-f]{3}$/i.test(v)) v = '#' + v[1] + v[1] + v[2] + v[2] + v[3] + v[3];
      if (!/^#[0-9a-f]{6}$/i.test(v)) return;
      setAccent(v.toLowerCase());
    });
  }

  els.langs.addEventListener('click', function (e) {
    var del = e.target.closest('[data-lang-del]');
    if (del) { removeLang(del.dataset.langDel); return; }
    var primary = e.target.closest('[data-lang-default]');
    if (primary) { promoteLanguage(primary.dataset.langDefault); return; }
    if (e.target.closest('[data-lang-add]')) addLang();
  });

  document.getElementById('lang-edit').addEventListener('change', function (e) { setEditLanguage(e.target.value); });
  els.langs.addEventListener('change', function (e) {
    var t=e.target, key=t.dataset.localeKey;
    if (!key) return;
    var row=state.languageDetails.find(function(d) { return d.id === t.dataset.localeId; });
    if (!row) return;
    var value=t.value.trim();
    if (key === 'folder') {
      value=value.toLowerCase();
      if (!CS.validLanguageFolder(value) || state.languageDetails.some(function(d) { return d !== row && d.folder === value; })) {
        t.value=row.folder;
        toast('Use a unique folder name with letters, numbers or hyphens. Images, fonts and assets are reserved.');
        return;
      }
    } else if (!value) { t.value=row[key]; return; }
    row[key]=value;
    afterStructureChange('Change a language label or folder');
  });

  els.langs.addEventListener('input', function (e) {
    var k=e.target.dataset.localeMeta;
    if (!k) return;
    state.localeMeta=state.localeMeta || {};
    var group=state.localeMeta[editLang] || (state.localeMeta[editLang]={});
    group[k]=e.target.value;
    schedulePreview(); save(); markEdit('Edit language search or share text');
  });

  els.langs.addEventListener('keydown', function (e) {
    if (e.target.id === 'lang-new' && e.key === 'Enter') { e.preventDefault(); addLang(); }
    else if (e.target.dataset.localeKey && e.key === 'Enter') { e.preventDefault(); e.target.blur(); }
  });

  /* ---------------- top bar ---------------- */

  /* the red zone asks in the panel, in its own words, and only the second press deletes */
  function openClearConfirm() {
    var ask = document.getElementById('clear-confirm');
    var first = document.getElementById('btn-clear');
    if (ask) ask.hidden = false;
    if (first) first.hidden = true;
    var yes = document.getElementById('btn-clear-yes');
    if (yes) yes.focus();
  }

  function closeClearConfirm() {
    var ask = document.getElementById('clear-confirm');
    var first = document.getElementById('btn-clear');
    if (ask) ask.hidden = true;
    if (first) first.hidden = false;
  }

  /* anything that replaces the campaign outright puts the old one aside first */
  function keepBackup() {
    if (!storageOk) return;
    try {
      var raw = localStorage.getItem(STORE_KEY);
      if (!raw) return;
      var parsed = JSON.parse(raw);
      if (!isState(parsed)) return;
      if (!(parsed.sections || []).length) return;
      localStorage.setItem(PREV_KEY, raw);
    } catch (err) { /* a full or blocked store is not worth failing the action for */ }
    updateRestoreButton();
  }

  function backupCampaign() {
    try {
      var raw = localStorage.getItem(PREV_KEY);
      if (!raw) return null;
      var parsed = JSON.parse(raw);
      return isState(parsed) ? parsed : null;
    } catch (err) { return null; }
  }

  function updateRestoreButton() {
    var btn = document.getElementById('btn-restore');
    if (!btn) return;
    var prev = backupCampaign();
    btn.hidden = !prev || !(prev.sections || []).length;
    if (!btn.hidden) {
      btn.textContent = (state && (state.sections || []).length)
        ? 'Bring back the campaign before this one'
        : 'Bring back the campaign before this one (' + (prev.sections || []).length + ' sections)';
    }
  }

  function restoreBackup() {
    var prev = backupCampaign();
    if (!prev) { toast('There is no earlier campaign saved in this browser.'); return; }
    keepBackup();
    state = normalize(JSON.parse(JSON.stringify(prev)));
    collapsed = new WeakSet();
    foldedItems = {};
    editLang = primaryLang();
    renderForm();
    renderPreview();
    save();
    toast('Restored: ' + (state.sections || []).length + ' sections.');
  }

  function clearAll() {
    keepBackup();
    state = blankState();
    collapsed = new WeakSet();
    foldedItems = {};
    editLang = primaryLang();
    renderForm();
    renderPreview();
    save();
    toast('Cleared. You are on a blank campaign.');
  }

  var undoBtn = document.getElementById('btn-undo');
  var redoBtn = document.getElementById('btn-redo');
  if (undoBtn) undoBtn.addEventListener('click', undo);
  if (redoBtn) redoBtn.addEventListener('click', redo);
  document.addEventListener('keydown', function (e) {
    var mod = e.metaKey || e.ctrlKey;
    if (!mod) return;
    /* while the cursor is in a box, undo belongs to the box: the browser puts back the letters just
       typed, rather than pulling the page apart under the person's hands */
    var t = e.target;
    var typing = t && (t.isContentEditable ||
      t.tagName === 'TEXTAREA' ||
      (t.tagName === 'INPUT' && /^(text|search|email|url|tel|number|password)$/i.test(t.type || 'text')));
    if (typing) return;
    var k = (e.key || '').toLowerCase();
    if (k === 'z' && !e.shiftKey) { e.preventDefault(); undo(); }
    else if ((k === 'z' && e.shiftKey) || k === 'y') { e.preventDefault(); redo(); }
  });

  document.getElementById('btn-export').addEventListener('click', exportSite);
  document.getElementById('btn-save-project').addEventListener('click', saveProject);

  /* Open the page on its own in a new tab: the real export, with none of the editor in it, built
     from what is on screen right now rather than the last saved copy. */
  function previewInTab() {
    try {
      /* the tab opens the preview page itself, at its own address, and the page is written into it:
         a blob address cannot play a video, and a real address can */
      var win = window.open('preview.html', '_blank');
      if (!win) {
        toast('The browser blocked the new tab. Allow pop-ups for this page and try again.');
        return;
      }
      /* The tab asks for the page as soon as it is ready, and the icon has to be cut before the page
         can carry it, so the ask is remembered and answered as soon as both are in hand. The window
         is opened before any of that, in the click itself, or the browser treats it as a pop-up. */
      var html = '';
      var asked = false;
      var iconNow = '';
      /* the page is written in whichever language the tab asks for: the one being edited here when
         the tab opens, then whichever language is picked in the tab's own header */
      var buildPage = function (language) {
        return CS.buildSite(state, { inline: true, preview: true, language: language || editLang, imageMap: previewImages(), icon: iconNow }).html;
      };
      var send = function () {
        if (!asked || !html) return;
        try { win.postMessage({ pvHtml: html }, location.origin); } catch (err) {}
      };
      var deliver = function (e) {
        if (e.source !== win || !e.data || !e.data.pvAsk) return;
        asked = true;
        send();
      };
      /* The tab's header carries the campaign's language menu. The page there has no editor around
         it, so the click comes back here and the page is written again in the chosen language; the
         language being edited in this window is left as it was. */
      var switchLanguage = function (e) {
        if (e.source !== win || !e.data || !e.data.pvLang) return;
        if (!win || win.closed) { window.removeEventListener('message', switchLanguage); return; }
        if (!state.languages || state.languages.indexOf(e.data.pvLang) < 0) return;
        html = buildPage(e.data.pvLang);
        send();
      };
      window.addEventListener('message', deliver);
      window.addEventListener('message', switchLanguage);
      setTimeout(function () { window.removeEventListener('message', deliver); }, 60000);
      previewIcon().then(function (icon) { return icon; }, function () { return ''; }).then(function (icon) {
        if (!win || win.closed) return;
        iconNow = icon || '';
        html = buildPage(editLang);
        send();
      });
      toast('Opened in a new tab. Resize the window to check the phone and desktop widths.');
    } catch (err) {
      toast(err && err.message ? err.message : 'The page could not be opened.');
    }
  }

  var previewTabBtn = document.getElementById('btn-preview-tab');
  if (previewTabBtn) previewTabBtn.addEventListener('click', previewInTab);
  var restoreBtn = document.getElementById('btn-restore');
  if (restoreBtn) restoreBtn.addEventListener('click', restoreBackup);

  els.fileProject.addEventListener('change', function () {
    var chosen = els.fileProject.files && els.fileProject.files[0];
    if (chosen) {
      /* the dialog stays up while the file is read, so a page that cannot be read has somewhere
         to say so. A load that works closes it from the success path. */
      try {
        if (!loadIsOpen()) openLoad();
        /* name the file and say it is being read, before the parse takes the thread: he should
           never be left looking at "Nothing read yet" after choosing something */
        impNote('Reading ' + (chosen.name || 'the file') + '\u2026');
        setTimeout(function () {
          try { loadProjectFile(chosen); }
          catch (err) { impNote('That file could not be read: ' + String((err && err.message) || err)); }
        }, 40);
      } catch (err) {
        impNote('That file could not be read: ' + String((err && err.message) || err));
      }
    }
    els.fileProject.value = '';
  });

  wireProjectDrop(document.getElementById('btn-load'), 'is-file-over');

  var moreMenu = document.getElementById('more-menu');
  function closeMenu() { if (moreMenu) moreMenu.open = false; }

  document.addEventListener('click', function (e) {
    var el = e.target.closest('[data-action]');
    if (el) {
      var action = el.dataset.action;
      if (action === 'load') { closeMenu(); openLoad(); }
      else if (action === 'save-project') { closeMenu(); saveProject(); }
      else if (action === 'clear') { closeMenu(); openClearConfirm(); }
      else if (action === 'clear-yes') { closeMenu(); closeClearConfirm(); clearAll(); }
      else if (action === 'clear-no') { closeMenu(); closeClearConfirm(); }
      else if (action === 'preview') { closeMenu(); previewInTab(); }
    }
    if (moreMenu && moreMenu.open && !moreMenu.contains(e.target)) closeMenu();
  });

  /* ---------------- the phone: three screens ----------------
     Below 900px the editor is not one long column any more. It is a list of sections, one section
     at a time, and the page. The same markup, the same fields, the same save: only the screen
     changes, so nothing about the desktop is touched. */
  var PH = { view: 'list', sec: 0 };

  function phPhone() {
    try { return window.matchMedia('(max-width:900px)').matches; } catch (e) { return false; }
  }

  function phEl(id) { return document.getElementById(id); }

  function phScrollTop() {
    var sc = phEl('editor');
    if (sc) sc.scrollTop = 0;
    window.scrollTo(0, 0);
  }

  /* everything the phone's chrome says about the campaign and the open section */
  function phSync() {
    var nameEl = phEl('ph-camp-name');
    if (nameEl) {
      var nm = textForLanguage(state.campaign, 'name', state.campaign.name || '', editLang);
      nameEl.textContent = String(nm || '').trim() || 'Untitled campaign';
    }
    var prev = els.sections.querySelector('.sec.is-phopen');
    if (prev) prev.classList.remove('is-phopen');
    var sec = state.sections[PH.sec];
    if (PH.sec >= state.sections.length) PH.sec = Math.max(0, state.sections.length - 1);
    if (PH.view === 'section' && sec) {
      var li = els.sections.querySelector('li.sec[data-si="' + PH.sec + '"]');
      if (li) {
        li.classList.add('is-phopen');
        var body = li.querySelector('.sec__body');
        if (body) body.hidden = false;
        var tog = li.querySelector('.sec__toggle');
        if (tog) tog.setAttribute('aria-expanded', 'true');
      }
      var nameOut = phEl('ph-secname');
      var metaOut = phEl('ph-secmeta');
      if (nameOut) nameOut.textContent = sectionName(sec, (SCHEMA[sec.type] || {}).label || '');
      if (metaOut) metaOut.textContent = 'Section ' + (PH.sec + 1) + ' of ' + state.sections.length;
      var foot = phEl('ph-secfoot');
      if (foot) foot.hidden = false;
      var fixed = sec.type === 'header' || sec.type === 'footer';
      var del = phEl('ph-del');
      if (del) del.hidden = fixed;
      var hide = phEl('ph-hide');
      if (hide) hide.textContent = sec.hidden ? 'Show this section' : 'Hide this section';
    } else {
      var f2 = phEl('ph-secfoot');
      if (f2) f2.hidden = true;
    }
    var re = phEl('ph-reorder');
    if (re) {
      var on = document.body.classList.contains('ph-moving');
      re.textContent = on ? 'Done' : 'Reorder';
      re.setAttribute('aria-pressed', on ? 'true' : 'false');
    }
    var back = phEl('ph-back-label');
    if (back) back.textContent = PH.view === 'settings' ? 'Sections' : 'Sections';
  }

  function phSetView(view, si) {
    if (si != null && si >= 0) PH.sec = si;
    PH.view = view;
    var b = document.body;
    b.classList.toggle('ph-list', view === 'list');
    b.classList.toggle('ph-section', view === 'section');
    b.classList.toggle('ph-settings', view === 'settings');
    b.classList.toggle('show-preview', view === 'preview');
    if (view !== 'list') b.classList.remove('ph-library');
    if (view !== 'list') b.classList.remove('ph-moving');
    /* the settings are a <details> on a desktop: on a phone the screen itself is the open panel */
    var st = document.getElementById('settings');
    if (st && view === 'settings') st.open = true;
    if (view === 'preview') {
      renderPreview();
      setTimeout(phWhere, 80);
      /* the page scrolls inside its own frame, so the line that names the section in view is
         kept fresh by a light timer while the preview is open */
      if (!PH.whereTimer) PH.whereTimer = setInterval(phWhere, 220);
    } else {
      if (PH.whereTimer) { clearInterval(PH.whereTimer); PH.whereTimer = 0; }
      phWhere();
    }
    phSync();
    phScrollTop();
  }

  function phOpenSection(si) {
    if (si == null || si < 0 || si >= state.sections.length) return;
    endInline(true);
    /* the section is open on the phone, so it must not stay folded: a later render would hide
       the fields again the moment anything redrew the list */
    var sec = state.sections[si];
    if (sec && collapsed && collapsed.delete) collapsed.delete(sec);
    phSetView('section', si);
    var show = function () {
      var li = els.sections.querySelector('li.sec[data-si="' + si + '"]');
      var body = li && li.querySelector('.sec__body');
      if (body) { body.hidden = false; body.removeAttribute('hidden'); }
    };
    show();
    setTimeout(show, 120);
    setTimeout(show, 400);
  }

  function phToggleReorder() {
    var on = document.body.classList.toggle('ph-moving');
    var re = phEl('ph-reorder');
    if (re) { re.textContent = on ? 'Done' : 'Reorder'; re.setAttribute('aria-pressed', on ? 'true' : 'false'); }
    if (on) toast('Tap the arrows to move a section.');
  }

  /* which section the page is showing: the first one whose bottom is still on screen */
  function phPreviewSection() {
    var doc = els.preview && els.preview.contentDocument;
    var win = els.preview && els.preview.contentWindow;
    if (!doc || !win) return null;
    var nodes = doc.querySelectorAll('section[data-ce]');
    /* the page header sticks to the top, so the section in view is the one under a line a third
       of the way down the screen, not simply the first one still on it */
    var line = Math.max(60, (win.innerHeight || 800) * 0.33);
    var best = null;
    for (var i = 0; i < nodes.length; i++) {
      var r = nodes[i].getBoundingClientRect();
      if (!r.height) continue;
      var n = Number(nodes[i].getAttribute('data-ce'));
      if (isNaN(n)) continue;
      if (r.top <= line && r.bottom > line) return n;
      if (r.top <= line) best = n;
    }
    return best;
  }

  function phWhere() {
    var el = phEl('ph-where');
    if (!el) return;
    if (PH.view !== 'preview') { el.hidden = true; return; }
    var si = phPreviewSection();
    var sec = si == null ? null : state.sections[si];
    var txt = sec ? sectionName(sec, (SCHEMA[sec.type] || {}).label || '') : '';
    if (txt) { el.textContent = 'Viewing: ' + txt; el.hidden = false; }
    else { el.hidden = true; }
  }

  function phWire() {
    if (els.preview) {
      els.preview.addEventListener('load', function () {
        try { els.preview.contentWindow.addEventListener('scroll', phWhere); } catch (e) {}
        phWhere();
      });
    }
    var on = function (id, fn) { var el = phEl(id); if (el) el.addEventListener('click', fn); };
    on('ph-settings', function () { phSetView('settings'); });
    on('ph-back', function () { phSetView('list'); });
    on('ph-preview', function () { phSetView('preview'); });
    on('ph-preview2', function () { phSetView('preview'); });
    on('ph-sections', function () { phSetView('list'); });
    on('ph-editsec', function () {
      var si = phPreviewSection();
      phOpenSection(si == null ? PH.sec : si);
    });
    on('ph-reorder', phToggleReorder);
    on('ph-add', function () {
      var open = document.body.classList.toggle('ph-library');
      if (open) {
        var lib = document.querySelector('.library');
        if (lib && lib.scrollIntoView) lib.scrollIntoView({ block: 'start', behavior: 'smooth' });
      }
    });
    on('ph-hide', function () {
      var sec = state.sections[PH.sec];
      if (!sec) return;
      sec.hidden = !sec.hidden;
      afterStructureChange(sec.hidden ? 'Hide section' : 'Show section');
      toast(sec.hidden ? 'Hidden. It stays in the editor and is left out of the download.' : 'Shown again on the page.');
      phSync();
    });
    on('ph-del', function () {
      var sec = state.sections[PH.sec];
      if (!sec) return;
      if (!window.confirm('Delete the "' + (SCHEMA[sec.type] || {}).label + '" section?')) return;
      state.sections.splice(PH.sec, 1);
      PH.sec = Math.max(0, Math.min(PH.sec, state.sections.length - 1));
      afterStructureChange('Delete section');
      if (!state.sections.length) phSetView('list'); else phSync();
    });

    /* the campaign name and the saved state, mirrored into the phone's own head */
    var status = phEl('status');
    var mirror = phEl('ph-camp-status');
    if (status && mirror && window.MutationObserver) {
      new MutationObserver(function () { mirror.textContent = status.textContent || 'Saved'; })
        .observe(status, { childList: true, characterData: true, subtree: true });
    }

    /* crossing the breakpoint: the phone screens only make sense while it is narrow */
    var mq = window.matchMedia('(max-width:900px)');
    var onChange = function () {
      if (mq.matches) {
        if (!document.body.classList.contains('ph-list') && !document.body.classList.contains('ph-section') &&
            !document.body.classList.contains('ph-settings') && !document.body.classList.contains('show-preview')) {
          phSetView('list');
        }
      } else {
        document.body.classList.remove('ph-list', 'ph-section', 'ph-settings', 'ph-reorder', 'ph-library');
        document.body.classList.remove('show-preview');
        renderForm();
        setTimeout(fitPreview, 0);
      }
    };
    if (mq.addEventListener) mq.addEventListener('change', onChange);
    else if (mq.addListener) mq.addListener(onChange);
  }

  /* The preview renders at a real device width and is scaled to fit its pane, so the
     page never scrolls sideways inside the editor. Scaling a live render keeps the
     text sharp: the browser lays the page out at full size, then shrinks the result. */
  var PREVIEW_WIDTHS = { desktop: 0, tablet: 820, phone: 390 };  /* 0 means: fill the pane at its own width */

  function fitPreview() {
    var stage = els.stage, frame = els.preview;
    if (!stage || !frame) return;
    var mode = stage.getAttribute('data-width') || 'desktop';
    var cs = window.getComputedStyle(stage);
    var padX = parseFloat(cs.paddingLeft) + parseFloat(cs.paddingRight);
    var padY = parseFloat(cs.paddingTop) + parseFloat(cs.paddingBottom);
    var availW = Math.max(120, stage.clientWidth - padX);
    var availH = Math.max(120, stage.clientHeight - padY);
    var fixed = PREVIEW_WIDTHS[mode] || 0;
    /* Desktop fills the pane at its own width, so the page is full size and readable.
       Tablet and phone keep their real widths and shrink only when the pane is narrower. */
    var logical = fixed ? fixed : Math.floor(availW);
    var scale = Math.min(1, availW / logical);
    frame.style.width = logical + 'px';
    frame.style.height = Math.ceil(availH / scale) + 'px';
    frame.style.transform = scale < 0.999 ? 'scale(' + scale + ')' : 'none';
    frame.style.transformOrigin = 'top center';
    frame.setAttribute('data-scale', scale.toFixed(4));
  }

  els.stage.setAttribute('data-width', els.stage.getAttribute('data-width') || 'desktop');
  fitPreview();
  if (window.ResizeObserver) new ResizeObserver(fitPreview).observe(els.stage);
  window.addEventListener('resize', fitPreview);

  var segButtons = document.querySelectorAll('.seg__btn');
  Array.prototype.forEach.call(segButtons, function (btn) {
    btn.addEventListener('click', function () {
      Array.prototype.forEach.call(segButtons, function (b) {
        b.setAttribute('aria-pressed', b === btn ? 'true' : 'false');
      });
      els.stage.setAttribute('data-width', btn.dataset.previewWidth);
      fitPreview();
    });
  });

  /* ---------------- import a page ----------------
     A page pasted or chosen as a file is read into the blocks the editor already has.

     The reader works in two passes. The first turns the page into a flat list of the things a page
     is made of: a heading, a paragraph, a run of links, a picture, a carousel, a row of share
     buttons, a table, a button. The second turns that list into blocks in the page's own order, and
     then tidies the result into one page rather than a stack: the opening takes the whole carousel,
     a run of links becomes one sources block with its addresses intact, the share row becomes the
     share block, the page's own credit line becomes the footer.

     Three things are deliberate. Pictures with a relative path are resolved against the page's own
     address before anything else reads them, so a page fetched from a site keeps its pictures. What
     cannot be read into a block keeps its markup in a custom-code block. What is page chrome (a
     "go to top" button, the page's own menu, the credit line the editor writes itself) is left out
     and named in the report.

     Every import ends with that report, in the panel above the sections: the pictures that could
     not be found, the links whose address was lost, the headings that arrived empty, the blocks
     that fell back to custom code, and the chrome that was dropped. A page that arrives partly is
     fine, as long as the person can see what is missing.

     Scripts never come across: they are dropped before the reader looks at anything, and a
     custom-code block strips them again as it is saved. */

  var IMPORT_LIMIT = 500;

  /* a row of these is the page's share row, not three pictures and three links */
  var IMP_SHARE_HOSTS = /^(?:x\.com|twitter\.com|instagram\.com|facebook\.com|fb\.com|wa\.me|whatsapp\.com|t\.me|telegram\.me|linkedin\.com|youtube\.com|youtu\.be|threads\.net|reddit\.com|pinterest\.com|mastodon\.social)$/i;
  var IMP_SLIDER_CLASS = /(?:^|[\s_-])(?:swiper|carousel|slider|slideshow|slick|glide|flickity|gallery|lightbox)(?:[\s_-]|$)/i;
  var IMP_TOP_CLASS = /(?:^|[\s_-])(?:scroll[-_]?top|back[-_]?to[-_]?top|to[-_]?top|go[-_]?top)(?:[\s_-]|$)/i;
  var IMP_TOP_LABEL = /^(?:go to top|back to top|scroll to top|to the top|top of page|jump to top)$/i;
  var IMP_CREDIT = /there ?is ?no ?earth ?b/i;

  /* what the last import found, kept until the next import or until it is hidden */
  var lastImportReport = null;
  /* the report being filled while a page is read */
  var impReport = null;

  function impNote(msg) {
    if (els.loadNote) els.loadNote.textContent = msg;
  }

  function impText(node) {
    return String((node && node.textContent) || '').replace(/\s+/g, ' ').replace(/^\s+|\s+$/g, '');
  }

  function impClean(s) {
    return String(s == null ? '' : s).replace(/\s+/g, ' ').replace(/^\s+|\s+$/g, '');
  }

  function impSkip(tag) {
    return tag === 'SCRIPT' || tag === 'STYLE' || tag === 'NOSCRIPT' || tag === 'IFRAME' ||
      tag === 'LINK' || tag === 'META' || tag === 'TEMPLATE' || tag === 'BASE' ||
      tag === 'TITLE' || tag === 'HEAD' || tag === 'BR';
  }

  var IMP_CONTAINER = { DIV: 1, SECTION: 1, ARTICLE: 1, MAIN: 1, ASIDE: 1, HEADER: 1, FOOTER: 1, ADDRESS: 1, DETAILS: 1, SUMMARY: 1 };
  var IMP_HEADING = { H1: 1, H2: 1, H3: 1, H4: 1, H5: 1, H6: 1 };
  var IMP_RAW = { SVG: 1, VIDEO: 1, AUDIO: 1, CANVAS: 1, FORM: 1, SELECT: 1, TEXTAREA: 1, BUTTON: 1, PICTURE: 1, OBJECT: 1, EMBED: 1 };

  function impIsAbsoluteUrl(u) {
    return /^(?:[a-z][a-z0-9+.-]*:|\/\/|#)/i.test(String(u || ''));
  }

  /* a relative path is only usable once it has the page's own address in front of it */
  function impResolve(url, base) {
    var u = String(url == null ? '' : url).replace(/^\s+|\s+$/g, '');
    if (!u) return '';
    if (impIsAbsoluteUrl(u)) return u;
    if (!base) return u;
    try { return new URL(u, base).href; } catch (e) { return u; }
  }

  function impHost(url) {
    try { return new URL(String(url || ''), 'https://x.invalid/').hostname.replace(/^www\./i, ''); } catch (e) { return ''; }
  }

  function impDrop(what) {
    if (impReport) impReport.dropped.push(what);
  }

  function impKeepPhoto(what, src, sec) {
    if (impReport) impReport.photos.push({ what: what, src: src, sec: sec || null });
  }

  function impLoseLink(label, sec) {
    if (impReport) impReport.links.push({ label: label, sec: sec || null });
  }

  function impEmpty(what, sec) {
    if (impReport) impReport.empty.push({ what: what, sec: sec || null });
  }

  function impCodeFallback(why, sec) {
    if (impReport) impReport.code.push({ why: why, sec: sec || null });
  }

  /* ---------- what is page chrome ----------
     A button that only goes back to the top, or an icon with nothing in it, is the page's own
     furniture: the editor has its own, and importing this one would put a stray band in the
     middle of the page. The name comes back so the report can say what went. */
  function impChromeLabel(el, tag) {
    var cls = String(el.getAttribute('class') || '');
    var id = String(el.getAttribute('id') || '');
    var label = impClean(el.getAttribute('aria-label') || el.getAttribute('title') || '');
    var href = String(el.getAttribute('href') || '');
    if (tag === 'BUTTON' && !impText(el)) return 'a button with only a picture in it';
    if (IMP_TOP_CLASS.test(cls) || IMP_TOP_CLASS.test(id)) return 'a "go to top" button';
    if (label && IMP_TOP_LABEL.test(label)) return 'a "' + label.toLowerCase() + '" button';
    if (href === '#top' || (href === '#' && /top/i.test(cls + ' ' + id))) return 'a "go to top" link';
    if (tag === 'NAV') return 'the page\'s own menu';
    return '';
  }

  /* ---------- what is a carousel, a share row, a run of links ---------- */

  /* a box holding several pictures and almost no words is one carousel, not five banners */
  function impSliderPics(el) {
    var imgs = el.querySelectorAll('img');
    if (imgs.length < 2) return null;
    var words = impText(el);
    var cls = String(el.getAttribute('class') || '') + ' ' +
      String((el.parentNode && el.parentNode.getAttribute && el.parentNode.getAttribute('class')) || '');
    if (IMP_SLIDER_CLASS.test(cls) && words.length < 400) return imgs;
    if (words.length < 40) return imgs;
    return null;
  }

  /* two or more links to the same handful of social sites, and little else, is the share row */
  function impShareLinks(el) {
    var as = el.querySelectorAll('a[href]');
    if (as.length < 2 || as.length > 6) return null;
    /* the box has to be the row itself: a card that happens to hold a share row inside it is not
       one, and treating it as one would swallow everything else on the card */
    var whole = impClean(el.textContent);
    var inLinks = 0;
    Array.prototype.forEach.call(as, function (a) { inLinks += impClean(a.textContent).length; });
    if (whole.length > inLinks + 40) return null;
    var social = 0;
    Array.prototype.forEach.call(as, function (a) {
      var host = impHost(a.getAttribute('href'));
      var name = impClean(a.getAttribute('aria-label') || '') + ' ' + impClean((a.querySelector('img') || { getAttribute: function () { return ''; } }).getAttribute('alt'));
      if (IMP_SHARE_HOSTS.test(host) || /whatsapp|instagram|facebook|twitter|\bx\b|telegram|linkedin|youtube/i.test(name)) social += 1;
    });
    if (social < 2) return null;
    if (social < as.length - 1) return null;
    /* a row of links to the same profile is a list of posts, which belongs in sources */
    var kinds = {};
    Array.prototype.forEach.call(as, function (a) {
      var ch = impShareChannel(a);
      if (ch) kinds[ch] = 1;
    });
    if (Object.keys(kinds).length < 2) return null;
    return as;
  }

  function impShareChannel(a) {
    var host = impHost(a.getAttribute('href'));
    var name = impClean(a.getAttribute('aria-label') || '') + ' ' +
      impClean((a.querySelector('img') || { getAttribute: function () { return ''; } }).getAttribute('alt')) + ' ' + impClean(a.getAttribute('title'));
    if (/whatsapp/i.test(name) || /whatsapp|wa\.me/i.test(host)) return 'whatsapp';
    if (/instagram/i.test(name) || /instagram/i.test(host)) return 'instagram';
    if (/facebook/i.test(name) || /facebook|fb\.com/i.test(host)) return 'facebook';
    if (/telegram/i.test(name) || /t\.me|telegram/i.test(host)) return 'telegram';
    if (/linkedin/i.test(name) || /linkedin/i.test(host)) return 'linkedin';
    if (/youtube/i.test(name) || /youtube|youtu\.be/i.test(host)) return 'youtube';
    if (/reddit/i.test(name) || /reddit/i.test(host)) return 'reddit';
    if (/x\.com|twitter/i.test(host)) return 'x';
    if (/twitter|(^|\s)x(\s|$)/i.test(name)) return 'x';
    return '';
  }

  /* A link is a button when the page draws it as one, or when it stands alone and is short. A
     short link inside a run of links is a link: that is what used to shatter a list of sources
     into a row of full-width buttons. */
  function impLooksButton(el, solo) {
    var cls = String(el.getAttribute('class') || '') + ' ' + String(el.getAttribute('role') || '');
    if (/(?:^|\s)(?:btn|button|cta|button--|btn--|act-now|call-to-action)(?:$|\s)/i.test(cls)) return true;
    if (String(el.getAttribute('role') || '') === 'button') return true;
    var t = impText(el);
    if (!el.getAttribute('href') || !t) return false;
    return !!solo && t.length <= 40;
  }

  /* ---------- pass one: the page as a list of things ---------- */
  function impBlocks(node, out, depth) {
    var kids = node.children || [];
    for (var i = 0; i < kids.length; i++) {
      var el = kids[i];
      /* an element inside a drawing reports its name in lower case, so compare in upper case */
      var tag = String(el.tagName || '').toUpperCase();
      if (impSkip(tag)) continue;
      if (depth > 10) { out.push({ kind: 'raw', html: el.outerHTML, why: 'nested too deep to read' }); continue; }
      var chrome = impChromeLabel(el, tag);
      if (chrome) { impDrop(chrome); impMarkImgs(el); continue; }
      if (IMP_HEADING[tag]) { out.push({ kind: 'heading', level: Number(tag.charAt(1)), text: impText(el) }); continue; }
      if (tag === 'P') {
        var txt = impText(el);
        var pics = el.querySelectorAll('img');
        var pas = el.querySelectorAll('a[href]');
        var plinks = [];
        Array.prototype.forEach.call(pas, function (a) {
          var lb = impText(a);
          if (lb) plinks.push({ label: lb, href: a.getAttribute('href') || '' });
        });
        if (txt) out.push({ kind: 'para', text: txt, links: plinks });
        impMarkImgs(el);
        /* every picture in the paragraph is kept, whether or not the paragraph has words in it */
        for (var pi = 0; pi < pics.length; pi++) {
          out.push({ kind: 'image', src: pics[pi].getAttribute('src') || '', alt: pics[pi].getAttribute('alt') || '', caption: '' });
        }
        continue;
      }
      if (tag === 'IMG') { impMarkImgs(el); out.push({ kind: 'image', src: el.getAttribute('src') || '', alt: el.getAttribute('alt') || '', caption: '' }); continue; }
      if (tag === 'FIGURE') {
        var fpics = el.querySelectorAll('img');
        impMarkImgs(el);
        var cap = impText(el.querySelector('figcaption'));
        for (var fi = 0; fi < fpics.length; fi++) {
          out.push({ kind: 'image', src: fpics[fi].getAttribute('src') || '', alt: fpics[fi].getAttribute('alt') || '', caption: fi === 0 ? cap : '' });
        }
        if (!fpics.length) { var ftext = impText(el); if (ftext) out.push({ kind: 'para', text: ftext }); }
        continue;
      }
      if (tag === 'UL' || tag === 'OL') { impList(el, out); continue; }
      if (tag === 'BLOCKQUOTE') {
        var cite = el.querySelector('cite') || el.querySelector('footer');
        var said = impText(el), who = impText(cite);
        if (who && said.indexOf(who) >= 0) said = said.replace(who, '').replace(/^\s+|\s+$/g, '');
        if (said) out.push({ kind: 'quote', text: said, cite: who });
        continue;
      }
      if (tag === 'TABLE') { impTable(el, out); continue; }
      if (tag === 'HR') { out.push({ kind: 'break' }); continue; }
      if (tag === 'A') { impAnchor(el, out); continue; }
      /* a row of share buttons and a carousel are one thing each, not their parts */
      var share = impShareLinks(el);
      if (share) { impMarkImgs(el); out.push({ kind: 'social', links: Array.prototype.slice.call(share) }); continue; }
      var slider = impSliderPics(el);
      if (slider) { impMarkImgs(el); out.push({ kind: 'gallery', pics: Array.prototype.map.call(slider, function (im) { return { src: im.getAttribute('src') || '', alt: im.getAttribute('alt') || '' }; }) }); continue; }
      if (IMP_RAW[tag]) { out.push({ kind: 'raw', html: el.outerHTML, why: 'a ' + tag.toLowerCase() + ' that holds its own drawing' }); continue; }
      if (IMP_CONTAINER[tag] && el.children.length) { impBlocks(el, out, depth + 1); continue; }
      if (impText(el)) { out.push({ kind: 'para', text: impText(el) }); continue; }
      if (el.children.length) impBlocks(el, out, depth + 1);
    }
  }

  function impList(el, out) {
    var items = [];
    var links = [];
    Array.prototype.forEach.call(el.children, function (li) {
      if (li.tagName !== 'LI') return;
      /* a list of links is a list of links: it becomes sources, not a numbered list of sentences */
      var as = li.querySelectorAll('a[href]');
      if (as.length === 1 && impClean(as[0].textContent) === impClean(li.textContent)) {
        links.push({ label: impClean(as[0].textContent), href: as[0].getAttribute('href') || '' });
        return;
      }
      var lead = li.querySelector('strong, b, h1, h2, h3, h4, h5, h6');
      var full = impText(li);
      if (!full) return;
      var title = impText(lead);
      var text = full;
      if (title && text.indexOf(title) === 0) text = text.slice(title.length);
      text = text.replace(/^[\s:.\u2013\u2014-]+/, '').replace(/^\s+|\s+$/g, '');
      items.push({ title: title || '', text: text });
    });
    if (links.length && !items.length) {
      links.forEach(function (l) { out.push({ kind: 'link', label: l.label, href: l.href }); });
      return;
    }
    if (items.length) out.push({ kind: 'list', items: items });
  }

  function impTable(el, out) {
    var rows = [];
    Array.prototype.forEach.call(el.rows || [], function (r) {
      var cells = [];
      Array.prototype.forEach.call(r.cells || [], function (c) { cells.push(impText(c)); });
      if (cells.length) rows.push(cells);
    });
    impMarkImgs(el);
    var pairs = rows.length > 0 && rows.every(function (r) { return r.length === 2; });
    if (pairs) out.push({ kind: 'table', items: rows.map(function (r) { return { value: r[0], label: r[1] }; }) });
    else if (rows.length) out.push({ kind: 'raw', html: el.outerHTML, why: 'a table with more than two columns' });
    /* a picture inside a table is still a picture, so it is kept after the table it sat in */
    Array.prototype.forEach.call(el.querySelectorAll('img'), function (im) {
      out.push({ kind: 'image', src: im.getAttribute('src') || '', alt: im.getAttribute('alt') || '', caption: '' });
    });
  }

  /* A picture the reader has taken somewhere is marked. The pass that sweeps up pictures nothing
     carried looks only at the unmarked ones, so an icon in a share row or an arrow in a button is
     not swept up as a banner of its own. */
  function impMarkImgs(el) {
    if (!el || !el.querySelectorAll) return;
    Array.prototype.forEach.call(el.querySelectorAll('img'), function (im) { try { im.__ceImported = 1; } catch (e) {} });
  }

  function impAnchor(el, out) {
    var href = String(el.getAttribute('href') || '');
    var label = impText(el);
    var imgs = el.querySelectorAll('img');
    var sibs = el.parentNode && el.parentNode.querySelectorAll ? el.parentNode.querySelectorAll('a[href]').length : 1;
    /* an icon-only link is the page's own action button: its name is the alt text or the label */
    if (!label && imgs.length === 1) {
      label = impClean(String(el.getAttribute('aria-label') || imgs[0].getAttribute('alt') || imgs[0].getAttribute('title') || '')
        .replace(/\s*(button|icon|logo)\s*$/i, ''));
      if (label) { impMarkImgs(el); out.push({ kind: 'button', label: label, href: href }); return; }
    }
    if (impLooksButton(el, sibs <= 1)) {
      impMarkImgs(el);
      out.push({ kind: 'button', label: label, href: href });
      /* a button with words carries an icon, not a picture; a button with no words is the picture */
      if (!label) {
        Array.prototype.forEach.call(imgs, function (im) {
          out.push({ kind: 'image', src: im.getAttribute('src') || '', alt: im.getAttribute('alt') || '', caption: '' });
        });
      }
      return;
    }
    if (label) out.push({ kind: 'link', label: label, href: href });
    impMarkImgs(el);
    Array.prototype.forEach.call(imgs, function (im) {
      out.push({ kind: 'image', src: im.getAttribute('src') || '', alt: im.getAttribute('alt') || '', caption: '' });
    });
  }

  /* ---------- pass two: the list as blocks ----------
     The page's own order is kept. What changes is the shape: pictures that belong to the opening
     go into it, a run of links becomes one sources block, and the share row becomes the share
     block, so the page reads as one page and not as its parts. */
  function impPlan(blocks) {
    var secs = [], i = 0, pending = '', prose = null;

    function mk(type, fields) {
      var s = CS.newSection(type);
      if (!s) return null;
      Object.keys(fields || {}).forEach(function (k) { s[k] = fields[k]; });
      return s;
    }
    function push(type, fields) {
      var s = mk(type, fields);
      if (s) secs.push(s);
      return s;
    }
    function flush() { if (prose) { secs.push(prose); prose = null; } }

    /* the page's own opening: a top heading, the pictures that follow it and a short line under it */
    if (blocks[0] && blocks[0].kind === 'heading' && blocks[0].level === 1) {
      var head = blocks[0].text;
      var skip = 1, stand = '', pics = [];
      while (blocks[skip] && (blocks[skip].kind === 'gallery' || blocks[skip].kind === 'image')) {
        var b0 = blocks[skip];
        if (b0.kind === 'gallery') {
          b0.pics.forEach(function (p) { if (p.src) pics.push(p); });
        } else if (b0.src) {
          pics.push({ src: b0.src, alt: b0.alt });
        }
        skip += 1;
      }
      if (blocks[skip] && blocks[skip].kind === 'para' && blocks[skip].text.length <= 220) {
        stand = blocks[skip].text;
        skip += 1;
      }
      push('hero', {
        headline: head,
        standfirst: stand,
        photos: pics.map(function (p) { return p.src; }),
        photoAlts: pics.map(function (p) { return p.alt || ''; }),
        showPhoto: pics.length ? 'yes' : 'no'
      });
      i = skip;
    }

    for (; i < blocks.length; i++) {
      var b = blocks[i];
      if (b.kind === 'heading') {
        flush();
        if (!b.text) { impEmpty('a heading', null); continue; }
        pending = b.text;
        continue;
      }
      if (b.kind === 'para') {
        if (!prose) { prose = mk('problem', { heading: pending, body: '', items: [] }); pending = ''; }
        if (prose) prose.body = prose.body ? prose.body + '\n\n' + b.text : b.text;
        /* a link inside a sentence stays a sentence: the address is the part that goes, so it is named */
        (b.links || []).forEach(function (l) { impLoseLink(l.label, prose); });
        continue;
      }
      if (b.kind === 'link') {
        /* a run of consecutive links is one sources block, with every address kept */
        var items = [];
        while (i < blocks.length && blocks[i].kind === 'link') {
          items.push({ title: blocks[i].label, url: blocks[i].href });
          i += 1;
        }
        i -= 1;
        flush();
        var srcSec = push('sources', { heading: pending, intro: '', note: '', style: 'list', items: items });
        if (!items.length && srcSec) impEmpty('a sources block', srcSec);
        pending = '';
        continue;
      }
      if (b.kind === 'list') { flush(); push('numbered', { heading: pending, intro: '', note: '', items: b.items }); pending = ''; continue; }
      if (b.kind === 'image') {
        flush();
        if (!b.src) { pending = ''; continue; }
        push('banner', { heading: pending, intro: b.caption || '', image: b.src });
        pending = '';
        continue;
      }
      if (b.kind === 'gallery') {
        flush();
        var made = 0;
        b.pics.forEach(function (p) {
          if (!p.src) return;
          push('banner', { heading: made === 0 ? pending : '', intro: '', image: p.src });
          made += 1;
        });
        pending = '';
        continue;
      }
      if (b.kind === 'quote') {
        flush();
        if (b.text) push('voices', { heading: pending, intro: '', items: [{ name: b.cite || '', quote: b.text, lang: '', shape: 'wide', photo: '', video: '' }] });
        pending = '';
        continue;
      }
      if (b.kind === 'button') { flush(); push('cta', { heading: pending, text: '', buttonLabel: b.label, buttonUrl: b.href }); pending = ''; continue; }
      if (b.kind === 'social') {
        flush();
        /* the page's own words for a share travel with it: a tweet's text is the caption */
        var caption = '';
        b.links.forEach(function (a) {
          if (caption) return;
          var href = String(a.getAttribute('href') || '');
          var m = /[?&]text=([^&]+)/i.exec(href);
          if (m) { try { caption = decodeURIComponent(m[1].replace(/\+/g, ' ')); } catch (e) { caption = ''; } }
        });
        var channels = { whatsapp: false, x: false, facebook: false, telegram: false, instagram: false, linkedin: false, reddit: false, email: false, copy: true };
        b.links.forEach(function (a) {
          var ch = impShareChannel(a);
          if (ch && channels.hasOwnProperty(ch)) channels[ch] = true;
        });
        push('share', { heading: pending, intro: '', caption: caption || '', channels: channels });
        pending = '';
        continue;
      }
      if (b.kind === 'table') { flush(); push('figures', { heading: pending, intro: '', items: b.items }); pending = ''; continue; }
      if (b.kind === 'break') { flush(); continue; }
      if (b.kind === 'raw') {
        flush();
        /* a heading the reader cannot carry inside a raw block keeps its own line above it */
        if (pending) push('problem', { heading: pending, body: '', items: [] });
        var codeSec = b.html ? push('code', { code: CS.cleanCode(b.html) }) : null;
        if (codeSec) impCodeFallback(b.why || 'kept its own HTML', codeSec);
        pending = '';
        continue;
      }
    }
    flush();
    if (pending) impEmpty('the heading "' + pending + '"', null);
    return secs;
  }

  /* ---------- the page's own colour ----------
     The campaign keeps the colour the page was built with, so an imported page looks like the same
     campaign rather than the editor's default. Only a colour the page actually uses more than once,
     and that is readable on the paper, is taken. */
  function impAccentOf(doc) {
    var css = '';
    Array.prototype.forEach.call(doc.querySelectorAll('style'), function (st) { css += String(st.textContent || '') + '\n'; });
    Array.prototype.forEach.call(doc.querySelectorAll('[style]'), function (el) { css += String(el.getAttribute('style') || '') + '\n'; });
    var found = css.match(/#[0-9a-f]{6}\b/gi) || [];
    var counts = {}, order = [];
    found.forEach(function (h) {
      h = h.toLowerCase();
      if (!counts[h]) { counts[h] = 0; order.push(h); }
      counts[h] += 1;
    });
    var best = '', bestN = 1;
    order.forEach(function (h) {
      var r = parseInt(h.slice(1, 3), 16), g = parseInt(h.slice(3, 5), 16), b = parseInt(h.slice(5, 7), 16);
      if (Math.max(r, g, b) - Math.min(r, g, b) < 26) return;   /* white, black and greys carry no colour */
      if (contrastRatio(h, PAPER_HEX) < CONTRAST_MIN) return;     /* too faint to be a link or a heading */
      if (counts[h] > bestN) { bestN = counts[h]; best = h; }
    });
    return best;
  }

  /* ---------- the page's own languages ----------
     A campaign draws the language button in its header only when it has two or more languages. A
     page that declares one language is imported as one language, so the button is not drawn at all
     instead of being drawn and leading nowhere. The header block itself is not touched: what
     changes is the campaign's list of languages, which is what the button reads. */
  function impLanguagesOf(doc) {
    var codes = [], seen = {};
    function add(code) {
      var c = String(code || '').toLowerCase().split('-')[0].replace(/[^a-z]/g, '');
      if (!c || c === 'x' || seen[c]) return;   /* x-default is not a language */
      seen[c] = 1;
      codes.push(c);
    }
    Array.prototype.forEach.call(doc.querySelectorAll('link[rel="alternate"][hreflang], link[hreflang]'), function (l) {
      add(l.getAttribute('hreflang'));
    });
    if (!codes.length && doc.documentElement) add(doc.documentElement.getAttribute('lang'));
    return codes;
  }

  function impLangEntry(code) {
    var name = String(code || '').toUpperCase();
    try {
      var n = new Intl.DisplayNames(['en'], { type: 'language' }).of(code);
      if (n && n.toLowerCase() !== String(code).toLowerCase()) name = n;
    } catch (e) { /* an old browser keeps the code */ }
    return { id: name, name: name, short: String(code || '').toUpperCase(), folder: String(code || 'language').toLowerCase() };
  }

  /* ---------- the report ----------
     Short and countable, five lines at most, and each line takes the person to the block it is
     about. No modal and no wall of warnings: it sits above the sections until it is hidden. */
  function impSummary(secs) {
    var counts = {}, order = [];
    secs.forEach(function (s) {
      if (!counts[s.type]) { counts[s.type] = 0; order.push(s.type); }
      counts[s.type] += 1;
    });
    return order.map(function (t) {
      var n = counts[t];
      return n + ' ' + String(CS.SECTION_LABELS[t] || t).toLowerCase();
    }).join(', ');
  }

  function impReportLine(text, sec, extra) {
    var b = document.createElement('button');
    b.type = 'button';
    b.className = 'imprep__line';
    b.innerHTML = '<span class="imprep__what">' + esc(text) + '</span>' +
      (extra ? '<span class="imprep__more">' + esc(extra) + '</span>' : '');
    if (sec) {
      b.addEventListener('click', function () { impGoToSection(sec); });
    } else {
      b.disabled = true;
    }
    return b;
  }

  function impGoToSection(sec) {
    var si = state.sections.indexOf(sec);
    if (si < 0) return;
    var li = openPanelSection(si);
    if (li && li.scrollIntoView) li.scrollIntoView({ block: 'center', behavior: 'smooth' });
  }

  function renderImportReport() {
    var sections = document.getElementById('sections');
    if (!sections || !sections.parentNode) return;
    var host = document.getElementById('import-report');
    if (!host) {
      host = document.createElement('div');
      host.id = 'import-report';
      host.className = 'imprep';
      sections.parentNode.insertBefore(host, sections);
    }
    var r = lastImportReport;
    if (!r) { host.hidden = true; host.innerHTML = ''; return; }
    host.hidden = false;
    host.innerHTML = '';

    var head = document.createElement('div');
    head.className = 'imprep__head';
    var title = document.createElement('p');
    title.className = 'imprep__title';
    title.textContent = 'What came across';
    var hide = document.createElement('button');
    hide.type = 'button';
    hide.className = 'imprep__hide';
    hide.setAttribute('data-imprep-hide', '1');
    hide.textContent = 'Hide';
    head.appendChild(title);
    head.appendChild(hide);
    host.appendChild(head);

    var sum = document.createElement('p');
    sum.className = 'imprep__sum';
    sum.textContent = (r.summary || (r.sections + ' blocks')) + '. ' +
      (r.missing ? 'Some of it needs a look.' : 'All of it came across.');
    host.appendChild(sum);

    var box = document.createElement('div');
    box.className = 'imprep__lines';
    if (r.photos.length) {
      var names = r.photos.slice(0, 3).map(function (p) { return p.src; }).join(', ');
      box.appendChild(impReportLine(
        r.photos.length + (r.photos.length === 1 ? ' picture could not be found' : ' pictures could not be found'),
        r.photos[0].sec,
        names + (r.photos.length > 3 ? ' and ' + (r.photos.length - 3) + ' more' : '')));
      box.appendChild(impReportLine('Add the page address in Load project and read it again, or replace them', null));
    }
    if (r.links.length) {
      var labels = r.links.slice(0, 2).map(function (l) { return '"' + l.label + '"'; }).join(', ');
      box.appendChild(impReportLine(
        r.links.length + (r.links.length === 1 ? ' link came across without its address' : ' links came across without their address'),
        r.links[0].sec,
        labels + (r.links.length > 2 ? ' and ' + (r.links.length - 2) + ' more' : '')));
    }
    if (r.empty.length) {
      box.appendChild(impReportLine(
        r.empty.length + (r.empty.length === 1 ? ' heading came across empty' : ' headings came across empty'),
        r.empty[0].sec,
        r.empty.slice(0, 2).map(function (e) { return e.what; }).join(', ')));
    }
    if (r.code.length) {
      box.appendChild(impReportLine(
        r.code.length + (r.code.length === 1 ? ' block kept its own HTML' : ' blocks kept their own HTML'),
        r.code[0].sec,
        'custom code: ' + r.code[0].why));
    }
    if (r.dropped.length) {
      box.appendChild(impReportLine(
        r.dropped.length + (r.dropped.length === 1 ? ' piece of page chrome left out' : ' pieces of page chrome left out'),
        null,
        r.dropped.join(', ')));
    }
    host.appendChild(box);
  }

  /* a report line points at the block it is about: the first one that carries the thing */
  function impLinkReport(secs) {
    if (!impReport) return;
    function firstWith(pred) {
      for (var i = 0; i < secs.length; i++) { if (pred(secs[i])) return secs[i]; }
      return null;
    }
    impReport.photos.forEach(function (p) {
      if (p.sec) return;
      p.sec = firstWith(function (s) {
        if (s.type === 'hero') return (s.photos || []).indexOf(p.src) >= 0 || s.image === p.src;
        if (s.type === 'banner') return s.image === p.src;
        return false;
      });
    });
  }

  /* ---------- what a page says about itself ---------- */
  function impMetaOf(doc) {
    function meta(sel) {
      var el = doc.querySelector(sel);
      return el ? String(el.getAttribute('content') || '').trim() : '';
    }
    var t = doc.querySelector('title');
    return {
      title: t ? String(t.textContent || '').trim() : '',
      description: meta('meta[name="description"]'),
      ogTitle: meta('meta[property="og:title"]') || meta('meta[name="og:title"]'),
      ogDescription: meta('meta[property="og:description"]') || meta('meta[name="og:description"]'),
      ogImage: meta('meta[property="og:image"]') || meta('meta[name="og:image"]')
    };
  }

  function impTakeMeta(meta) {
    var took = [];
    var kept = [];
    state.localeMeta = state.localeMeta || {};
    var group = state.localeMeta[editLang] || (state.localeMeta[editLang] = {});
    function fill(key, value, label) {
      if (!value) return;
      if (String(group[key] || '').trim()) { kept.push(label); return; }
      group[key] = value;
      took.push(label);
    }
    fill('title', meta.title || meta.ogTitle, 'meta title');
    fill('description', meta.description, 'meta description');
    fill('ogTitle', meta.ogTitle, 'social title');
    fill('ogDescription', meta.ogDescription, 'social description');
    if (!String(state.campaign.name || '').trim() && (meta.title || meta.ogTitle)) {
      state.campaign.name = meta.title || meta.ogTitle;
      took.push('campaign name');
    }
    if (meta.ogImage) {
      if (!String(state.campaign.shareImage || '').trim()) { state.campaign.shareImage = meta.ogImage; took.push('share image'); }
      else kept.push('share image');
    }
    return { took: took, kept: kept };
  }

  /* ---------- the entry point ---------- */
  function importHtml(html, from, givenBase) {
    var src = String(html == null ? '' : html);
    if (!src.replace(/\s+/g, '')) { impNote('That file is empty.'); return 0; }
    var doc = null;
    try { doc = new DOMParser().parseFromString(src, 'text/html'); } catch (e) { doc = null; }
    if (!doc || !doc.body) { impNote('That could not be read as HTML.'); return 0; }

    impReport = { from: from || 'the page', base: '', photos: [], links: [], empty: [], code: [], dropped: [], summary: '', sections: 0, missing: false };

    /* the page's own address, so a relative picture path can be resolved before anything reads it */
    var base = impClean(givenBase || '');
    if (base && !/^[a-z]+:\/\//i.test(base)) base = 'https://' + base;
    if (!base) {
      var canon = doc.querySelector('link[rel="canonical"]');
      var ogUrl = doc.querySelector('meta[property="og:url"]');
      var declared = canon ? impClean(canon.getAttribute('href')) : '';
      if (!declared && ogUrl) declared = impClean(ogUrl.getAttribute('content'));
      if (/^https?:\/\//i.test(declared)) base = declared;
    }
    impReport.base = base;

    /* every picture and every link address is made absolute here, once, before the reader runs */
    /* a lazy-loaded picture keeps its address in a data attribute, so it is moved to src first */
    Array.prototype.forEach.call(doc.querySelectorAll('img'), function (im) {
      if (impClean(im.getAttribute('src'))) return;
      var lazy = impClean(im.getAttribute('data-src') || im.getAttribute('data-lazy-src') || im.getAttribute('data-original') || '');
      if (lazy) im.setAttribute('src', lazy);
    });
    var photos = doc.querySelectorAll('img[src], source[srcset], video[poster]');
    Array.prototype.forEach.call(photos, function (im) {
      var attr = im.tagName === 'SOURCE' ? 'srcset' : (im.tagName === 'VIDEO' ? 'poster' : 'src');
      var v = String(im.getAttribute(attr) || '');
      if (!v || /^data:/i.test(v)) return;
      var first = attr === 'srcset' ? v.split(',')[0].replace(/\s+\d.*$/, '') : v;
      if (impIsAbsoluteUrl(first)) return;
      if (base) {
        im.setAttribute(attr, impResolve(first, base));
      } else {
        impReport.photos.push({ what: 'no address given', src: first, sec: null });
      }
    });
    Array.prototype.forEach.call(doc.querySelectorAll('a[href]'), function (a) {
      var h = String(a.getAttribute('href') || '');
      if (!h || impIsAbsoluteUrl(h)) return;
      if (base) a.setAttribute('href', impResolve(h, base));
    });

    var meta = impMetaOf(doc);

    /* the page's own credit line and menu are furniture the editor writes itself */
    var footerText = '';
    Array.prototype.forEach.call(doc.querySelectorAll('footer'), function (f) {
      var t = impText(f);
      if (t && IMP_CREDIT.test(t)) { impDrop('the page\'s own credit line'); }
      else if (t && !footerText) { footerText = t; impDrop('the page\'s own footer, now the footer block'); }
      if (f.parentNode) f.parentNode.removeChild(f);
    });

    var blocks = [];
    impBlocks(doc.body, blocks, 0);
    if (!blocks.length) {
      /* a page that fills itself in with scripts arrives as an empty shell: say that, not "nothing looked like a heading" */
      var shell = impText(doc.body);
      var scripts = doc.querySelectorAll('script').length;
      var rootish = doc.querySelector('#root, #app, #__next, #__nuxt, [data-reactroot], [ng-app]');
      impReport = null;
      if (shell.length < 400 && (scripts >= 2 || rootish)) {
        impNote('That page builds itself with scripts, so the file holds an empty shell and saving it again will not change that: this page cannot be imported. Its words can be copied into Text blocks by hand.');
        return 0;
      }
      impNote('Nothing on that page looked like a heading, a paragraph, a list or a picture.');
      return 0;
    }
    var secs = impPlan(blocks);
    /* Nothing may be lost. Whatever path a picture took, any picture on the page that the plan did
       not carry is added at the end, so a page never arrives without its pictures. */
    var carried = JSON.stringify(secs);
    Array.prototype.forEach.call(doc.querySelectorAll('img'), function (im) {
      if (im.__ceImported) return;
      var v = String(im.getAttribute('src') || '').trim();
      if (!v || /^data:/i.test(v)) return;
      var bare = v.replace(/^https?:/i, '').split('//').pop();
      if (carried.indexOf(v) >= 0 || (bare && carried.indexOf(bare) >= 0)) return;
      var pic = CS.newSection('banner');
      if (!pic) return;
      pic.heading = '';
      pic.intro = im.getAttribute('alt') || '';
      pic.image = v;
      secs.push(pic);
    });
    if (!secs.length) { impReport = null; impNote('Nothing on that page could be read into a block.'); return 0; }

    /* the page's own colour, so the campaign looks like itself */
    var accent = impAccentOf(doc);
    /* and the languages it declares, so the header is not given a language button it cannot use */
    var langs = impLanguagesOf(doc);

    var left = 0;
    if (secs.length > IMPORT_LIMIT) { left = secs.length - IMPORT_LIMIT; secs = secs.slice(0, IMPORT_LIMIT); }

    impLinkReport(secs);
    impReport.sections = secs.length;
    impReport.summary = secs.length + (secs.length === 1 ? ' block' : ' blocks') + ': ' + impSummary(secs);
    impReport.missing = !!(impReport.photos.length || impReport.links.length || impReport.empty.length || impReport.code.length);

    pendingImport = { secs: secs, meta: meta, left: left, report: impReport, footerText: footerText, accent: accent, base: base, langs: langs };
    impNote('Read ' + (from || 'that page') + ': ' + secs.length + ' block' + (secs.length === 1 ? '' : 's') + ', ' + impSummary(secs) + '.');
    if (els.loadChoice) {
      els.loadChoice.hidden = false;
      if (els.loadQuestion) els.loadQuestion.textContent = 'Replace the campaign you have open with this page, or add its ' +
        secs.length + ' block' + (secs.length === 1 ? '' : 's') + ' to it? Nothing has changed yet.';
    }
    return secs.length;
  }

  /* the answer to that question: replace the campaign, or add the page to it */
  var pendingImport = null;

  function importCommit(mode) {
    if (!pendingProject) { commitImport(mode); return; }
    var proj = pendingProject;
    /* A page from this version carries no pictures: they are files in the images folder beside it.
       Replacing the campaign with that copy would take every photo off the campaign, so it asks a
       second time, in the plainest words, and only a second click on that button goes ahead. */
    if (mode === 'replace' && pageImagesNote && !photosLossOk) {
      photosLossOk = true;
      if (els.loadQuestion) els.loadQuestion.textContent = 'This page does not carry its pictures. They live in the images folder beside it, so they cannot come out of the page. Replacing the campaign with it removes every photo that is not in the page. To keep them, close this and load the zip, or campaign-project.json from the zip.';
      if (els.loadReplace) els.loadReplace.textContent = 'Replace anyway, without the photos';
      impNote('Nothing has changed yet. This needs a second yes.');
      return;
    }
    pendingProject = null;
    if (els.loadChoice) els.loadChoice.hidden = true;
    if (mode === 'replace') { applyProjectText(proj.text); return; }
    var incoming = [];
    try { incoming = (JSON.parse(proj.text).sections || []).filter(function (x) { return x && x.type !== 'header' && x.type !== 'footer'; }); }
    catch (e) { loadFail(new Error('That project could not be read.')); return; }
    var put = state.sections.length;
    while (put > 0 && (state.sections[put - 1].type === 'cta' || state.sections[put - 1].type === 'footer')) put--;
    Array.prototype.splice.apply(state.sections, [put, 0].concat(incoming));
    afterStructureChange('Add a project');
    impNote(incoming.length + ' sections added from the project. Undo takes them back.');
    toast('Added ' + incoming.length + ' sections from the project.');
    closeLoad();
  }

  function commitImport(mode) {
    if (!pendingImport) return;
    var p = pendingImport;
    pendingImport = null;
    if (els.loadChoice) els.loadChoice.hidden = true;
    var metaTaken = impTakeMeta(p.meta);
    if (mode === 'replace') {
      /* the campaign's own header and footer are kept: the page brings content, not the editor's frame */
      var head = [], foot = [];
      state.sections.forEach(function (s) {
        if (s.type === 'header') head.push(s);
        if (s.type === 'footer') foot.push(s);
      });
      state.sections = head.concat(p.secs, foot);
      /* the campaign takes the page's own colour and name, so the imported page looks like the
         campaign it came from rather than like the editor */
      if (p.accent) { state.campaign.customOn = true; state.campaign.customAccent = p.accent; state.campaign.accent = p.accent; }
      /* one language on the page means one language in the campaign, and no language button */
      var codes = p.langs || [];
      if (codes.length <= 1) {
        var one = codes.length ? impLangEntry(codes[0]) : null;
        if (one) {
          state.languages = [one.id];
          state.languageDetails = [{ id: one.id, name: one.name, short: one.short, folder: one.folder }];
        } else {
          var first = (state.languages || [])[0] || 'English';
          var det = (state.languageDetails || []).filter(function (d) { return d && d.id === first; });
          state.languages = [first];
          state.languageDetails = det;
        }
        if (impReport) impReport.dropped.push('the language button (the page is in one language)');
      } else {
        /* two or more: the campaign lists the languages the page declares, keeping the folders and
           short names of the ones it already had */
        var had = {};
        CS.languageEntries(state).forEach(function (e) { had[String(e.code || '').toLowerCase()] = e; });
        var ids = [], dets = [];
        codes.forEach(function (c) {
          var e = had[c] || impLangEntry(c);
          if (ids.indexOf(e.id) >= 0) return;
          ids.push(e.id);
          dets.push({ id: e.id, name: e.name, short: e.short, folder: e.folder });
        });
        state.languages = ids;
        state.languageDetails = dets;
      }
      if (state.languages.indexOf(editLang) < 0) editLang = state.languages[0];
      var pageName = impClean((p.meta && (p.meta.ogTitle || p.meta.title)) || '');
      if (!pageName) {
        p.secs.forEach(function (s) { if (!pageName && s.type === 'hero') pageName = impClean(s.headline); });
      }
      if (pageName) state.campaign.name = pageName;
      /* the placeholder words belong to the campaign the editor opens with, not to a page that was
         imported: an imported campaign keeps the standard footer, the page's own footer words and
         the description it had before the placeholder campaign existed */
      delete state.campaign.creditLine;
      if (state.campaign.description === 'Your campaign description') delete state.campaign.description;
      lastImportReport = p.report;
      afterStructureChange('Replace with a page');
    } else {
      var at = state.sections.length;
      while (at > 0 && (state.sections[at - 1].type === 'cta' || state.sections[at - 1].type === 'footer')) at--;
      Array.prototype.splice.apply(state.sections, [at, 0].concat(p.secs));
      lastImportReport = p.report;
      afterStructureChange('Add a page');
    }
    /* the page's own footer line, if it had one, is the footer block's text */
    if (p.footerText) {
      var footSec = null;
      state.sections.forEach(function (s) { if (s.type === 'footer') footSec = s; });
      if (footSec && !impClean(footSec.text)) footSec.text = p.footerText.slice(0, 300);
    }
    renderImportReport();
    var msg = p.secs.length + ' block' + (p.secs.length === 1 ? '' : 's') + (mode === 'replace' ? ' now stand in place of the campaign: ' : ' added: ') + impSummary(p.secs) + '.';
    if (p.left) msg += ' ' + p.left + ' more were left out, to keep the page a page.';
    if (metaTaken.took.length) msg += ' Took the page\'s ' + metaTaken.took.join(', ') + ' into Campaign settings.';
    if (metaTaken.kept.length) msg += ' Left your own ' + metaTaken.kept.join(', ') + ' alone.';
    impNote(msg + ' The report above the sections says what needs a look.');
    toast(mode === 'replace' ? 'Campaign replaced with the page.' : 'Page added: ' + p.secs.length + ' blocks.');
    closeLoad();
  }

  /* the report is a note, not part of the campaign: hiding it touches nothing else */
  document.addEventListener('click', function (e) {
    var btn = e.target && e.target.closest ? e.target.closest('[data-imprep-hide]') : null;
    if (!btn) return;
    lastImportReport = null;
    renderImportReport();
  });

  /* ---------------- the Load project dialog ----------------
     One entry point for everything that can come in from outside: a project file, an exported
     zip, or a page's HTML, chosen as a file or pasted. The kind is read from the file itself,
     so there is nothing to pick before choosing. */

  function openLoad() {
    if (!els.loadModal) { if (els.fileProject) els.fileProject.click(); return; }
    els.loadModal.hidden = false;
    pendingImport = null;
    pendingProject = null;
    if (els.loadChoice) els.loadChoice.hidden = true;
    impNote('Nothing read yet.');
    if (els.loadChoose) els.loadChoose.focus();
  }

  function closeLoad() {
    if (els.loadModal) els.loadModal.hidden = true;
    photosLossOk = false;
    if (els.loadReplace) els.loadReplace.textContent = 'Replace the campaign';
  }

  function loadIsOpen() {
    return !!(els.loadModal && !els.loadModal.hidden);
  }

  if (els.loadChoose) {
    els.loadChoose.addEventListener('click', function () { if (els.fileProject) els.fileProject.click(); });
  }
  if (els.loadReplace) els.loadReplace.addEventListener('click', function () { importCommit('replace'); });
  if (els.loadAdd) els.loadAdd.addEventListener('click', function () { importCommit('add'); });
  if (els.loadModal) {
    els.loadModal.addEventListener('click', function (e) {
      if (e.target && e.target.hasAttribute && e.target.hasAttribute('data-load-close')) closeLoad();
    });
    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape' && loadIsOpen()) closeLoad();
    });
  }

  /* ---------------- start ---------------- */

  function collapseRest() {
    state.sections.forEach(function (s, i) { if (i > 0) collapsed.add(s); });
  }

  state = load();
  editLang = primaryLang();
  collapseRest();
  renderFonts();
  renderPalette();
  renderForm();
  renderPreview();
  pushHistory('Start');
  setStatus('Ready', 'saved');
  phWire();
  if (phPhone()) phSetView('list');

  /* the lists a finger scrolls: the block library, the page's sections, the import sheet and a
     language dropdown. Each one ignores a click that was really a drag. */
  guardListTaps(els.palette);
  guardListTaps(els.sections);
  guardListTaps(document.querySelector('.loadmodal__box'));

  /* the build this file is: read by an automated check, never shown on screen */
  document.documentElement.setAttribute('data-build', BUILD_ID);

  window.CampaignEditor = {
    getState: function () { return clone(state); },
    setState: function (next) {
      if (!isState(next)) throw new Error('Invalid state');
      state = normalize(next);
      editLang = primaryLang();
      collapsed = new WeakSet();
    foldedItems = {};
      renderForm();
      renderPreview();
      save();
    },
    buildZip: buildZip,
    renderPreview: renderPreview,
    undo: undo,
    redo: redo,
    historyInfo: function () { return { index: histIndex, length: history.length, label: histIndex >= 0 ? history[histIndex].label : '' }; },
    setLang: setEditLanguage,
    blankState: blankState,
    importHtml: importHtml
  };
})();

