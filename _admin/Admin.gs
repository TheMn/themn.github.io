/**
 * Private admin page for themn.github.io, runs on Google Apps Script.
 * Jekyll skips folders starting with "_", so this is never part of the website.
 *
 * It lives in the same Apps Script project as the contact form, as extra files.
 *
 * Setup:
 *   1. On GitHub, create a fine-grained token with access to this repository only
 *      and the "Contents: Read and write" permission.
 *   2. In the contact form project, add a script file named "Admin" with this code
 *      and an HTML file named "Index" with the content of Index.html.
 *   3. Project Settings > Script Properties: add GITHUB_TOKEN with the token.
 *   4. Deploy > New deployment > Web app, with
 *      "Execute as: Me" and "Who has access: Only myself".
 *      The contact form keeps its own deployment.
 *   5. Bookmark the new web app URL.
 *
 * Setup of the Analysis tab:
 *   1. Create an account on https://www.goatcounter.com and enter its name in the
 *      Settings tab. The website counts visits from then on.
 *   2. On GoatCounter, open the API page from the user menu and create a token with
 *      only the "Read statistics" permission.
 *   3. Project Settings > Script Properties: add GOATCOUNTER_TOKEN with the token.
 */
var OWNER  = 'TheMn';
var REPO   = 'themn.github.io';
var BRANCH = 'master';

var HOME     = 'README.md';
var CONFIG   = '_config.yml';
var CONTACT  = '_includes/contact.md';
var CV       = 'Amirhossein_Mahdinejad.pdf';
var PORTRAIT = 'assets/photo/Amirhossein-Mahdinejad.jpg';
var POSTS    = '_posts';
var GALLERY  = '_data/gallery.json';
var PHOTOS   = 'assets/images/gallery';
var UPLOADS  = 'assets/images/uploads';

// The Analysis tab compares this many days with the same number before them.
var DAYS = 30;

function doGet() {
  checkOwner_();
  return HtmlService.createHtmlOutputFromFile('Index')
    .setTitle('Website admin')
    .addMetaTag('viewport', 'width=device-width, initial-scale=1');
}

/* Called from the page */

function load() {
  checkOwner_();
  var site = read_();
  return {
    home: site.home,
    settings: {
      title: getField_(site.config, 'title'),
      description: getField_(site.config, 'description'),
      unsplash: getField_(site.config, 'unsplash_username'),
      goatcounter: getField_(site.config, 'goatcounter_code'),
      contact: site.contact,
      sha: site.settingsSha,
      portrait: 'https://raw.githubusercontent.com/' + OWNER + '/' + REPO + '/' + site.head + '/' + PORTRAIT
    },
    drafts: drafts_(),
    posts: site.posts.map(function (post) {
      return { path: post.path, sha: post.sha, title: post.title, date: post.date, content: post.content };
    }),
    photos: site.photos,
    gallerySha: site.gallerySha,
    imageBase: 'https://raw.githubusercontent.com/' + OWNER + '/' + REPO + '/' + BRANCH
  };
}

// The numbers of the Analysis tab, or what is still missing to show them.
function loadAnalysis() {
  checkOwner_();
  var code = getField_(read_().config, 'goatcounter_code');
  if (!code) return { missing: 'Enter your GoatCounter account name in the Settings tab to start counting visits.' };
  if (!PropertiesService.getScriptProperties().getProperty('GOATCOUNTER_TOKEN')) {
    return { missing: 'Add your GoatCounter token as GOATCOUNTER_TOKEN in the Script Properties to see the numbers here.' };
  }

  var today = Date.parse(Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyy-MM-dd'));
  function day(offset) { return new Date(today + offset * 86400000).toISOString().slice(0, 10); }
  var days = [];
  for (var i = 1 - 2 * DAYS; i <= 0; i++) days.push(day(i));

  // GoatCounter works in UTC and cuts days off at the edges, so ask for a bit more.
  var hits = goatcounter_(code, 'hits', { start: day(-2 * DAYS - 1), end: day(2), limit: 100 }).hits || [];

  // Adds up the visits of some pages or events, as one number per day.
  function daily(test) {
    var byDay = {};
    hits.filter(test).forEach(function (hit) {
      (hit.stats || []).forEach(function (stat) { byDay[stat.day] = (byDay[stat.day] || 0) + stat.daily; });
    });
    return days.map(function (day) { return byDay[day] || 0; });
  }
  function compare(numbers) {
    function sum(list) { return list.reduce(function (a, b) { return a + b; }, 0); }
    return { now: sum(numbers.slice(DAYS)), before: sum(numbers.slice(0, DAYS)) };
  }
  function event(name) { return compare(daily(function (hit) { return hit.event && hit.path === name; })); }

  var pages  = hits.filter(function (hit) { return !hit.event; });
  var visits = daily(function (hit) { return !hit.event; });
  function list(name) {
    if (!pages.length) return [];
    return goatcounter_(code, name, {
      start: day(1 - DAYS),
      end: day(2),
      limit: 100,
      // Without this, downloads and messages would count as visits too.
      include_paths: pages.map(function (hit) { return hit.path_id; }).join(',')
    }).stats || [];
  }
  return {
    downloads: event('cv-download'),
    messages: event('contact-message'),
    visits: compare(visits),
    chart: visits.slice(DAYS).map(function (count, i) { return { day: days[DAYS + i], count: count }; }),
    sources: sources_(list('toprefs')),
    countries: list('locations').slice(0, 8).map(function (place) {
      return { name: place.name === '(unknown)' ? 'Unknown' : place.name, count: place.count };
    })
  };
}

function preview(text) {
  checkOwner_();
  return github_('markdown', { text: text, mode: 'markdown' });
}

function saveHome(form) {
  checkOwner_();
  var site = read_();
  if (site.home.sha !== form.sha) throw new Error(CHANGED);
  commit_(site, 'Edit homepage', [textFile_(HOME, tidy_(form.content) + '\n')]);
  return 'Homepage saved. The website updates in about a minute.';
}

function saveSettings(form) {
  checkOwner_();
  var site = read_();
  if (site.settingsSha !== form.sha) throw new Error(CHANGED);

  var config = site.config;
  config = setField_(config, 'title', JSON.stringify(form.title.trim()));
  config = setField_(config, 'description', JSON.stringify(form.description.trim()));
  config = setField_(config, 'unsplash_username', JSON.stringify(form.unsplash.trim().replace(/^@/, '')));
  config = setField_(config, 'goatcounter_code', JSON.stringify(accountName_(form.goatcounter)));
  var files = [textFile_(CONFIG, config), textFile_(CONTACT, tidy_(form.contact) + '\n')];

  // The CV and the portrait keep their names, so links to them stay the same.
  if (hasFile_(form.cv)) {
    if (!/\.pdf$/i.test(form.cv.getName())) throw new Error('The CV has to be a PDF file.');
    files.push({ path: CV, contents: Utilities.base64Encode(form.cv.getBytes()) });
  }
  if (hasFile_(form.portrait)) {
    files.push({ path: PORTRAIT, contents: Utilities.base64Encode(form.portrait.getBytes()) });
  }
  commit_(site, 'Edit settings', files);
  return 'Settings saved. The website updates in about a minute.';
}

// Adds a post, or changes the one in form.path.
function savePost(form) {
  checkOwner_();
  checkTitleAndDate_(form);
  var site = read_();
  var path = form.path;
  var head = 'layout: post';

  if (path) {
    var old = find_(site.posts, 'path', path);
    if (!old || old.sha !== form.sha) throw new Error(CHANGED);
    head = old.head;
  } else {
    path = POSTS + '/' + form.date + '-' + slug_(form.title) + '.md';
    if (find_(site.posts, 'path', path)) throw new Error('There is already a post with this title and date.');
  }

  head = setField_(head, 'title', JSON.stringify(form.title));
  head = setField_(head, 'date', form.date);
  var text = '---\n' + head + '\n---\n\n' + tidy_(form.content) + '\n';

  commit_(site, (form.path ? 'Edit post: ' : 'Add post: ') + form.title, [textFile_(path, text)]);
  if (form.draft) deleteDraft_(form.draft);
  return 'Post saved. The website updates in about a minute.';
}

function removePost(form) {
  checkOwner_();
  if (form.draft) {
    deleteDraft_(form.draft);
    return 'Draft deleted.';
  }
  var site = read_();
  var post = find_(site.posts, 'path', form.path);
  if (!post || post.sha !== form.sha) throw new Error(CHANGED);
  commit_(site, 'Delete post: ' + post.title, [], [{ path: post.path }]);
  return 'Post deleted. The website updates in about a minute.';
}

// The repository is public, so drafts stay in the owner's Google account.
// Each value there is limited to 9 KB, so longer drafts are saved in parts.
function saveDraft(form) {
  checkOwner_();
  var text  = JSON.stringify({ title: String(form.title || '').trim() || 'Untitled', content: tidy_(form.content) });
  var parts = Utilities.base64Encode(text, Utilities.Charset.UTF_8).match(/.{1,8000}/g);
  var id    = Date.now();
  var saved = {};
  parts.forEach(function (part, i) { saved['draft-' + id + '-' + i] = part; });
  PropertiesService.getUserProperties().setProperties(saved);
  // The old copy goes last, so a failed save never loses a draft.
  if (form.draft) deleteDraft_(form.draft);
  return 'Draft saved. Only you can see it.';
}

// Adds a photo, or changes the one that uses form.path as its image.
function savePhoto(form) {
  checkOwner_();
  checkTitleAndDate_(form);
  var site    = read_();
  var file    = hasFile_(form.image) ? form.image : null;
  var added   = [];
  var deleted = [];
  var photo   = {};

  if (form.path) {
    photo = find_(site.photos, 'image', form.path);
    if (!photo || site.gallerySha !== form.sha) throw new Error(CHANGED);
  } else {
    if (!file) throw new Error('Choose an image.');
    site.photos.unshift(photo);
  }

  if (file) {
    var image = imageFile_(PHOTOS + '/' + form.date, form.title, file);
    added.push(image);
    deleted = photoFile_(photo);
    photo.image = '/' + image.path;
  }

  photo.title   = form.title;
  photo.date    = form.date;
  photo.caption = tidy_(form.caption);
  photo.tags    = form.tags.split(',').map(function (tag) { return tag.trim(); }).filter(Boolean);
  added.push(photoList_(site));

  commit_(site, (form.path ? 'Edit photo: ' : 'Add photo: ') + form.title, added, deleted);
  return 'Photo saved. The website updates in about a minute.';
}

function removePhoto(form) {
  checkOwner_();
  var site  = read_();
  var photo = find_(site.photos, 'image', form.path);
  if (!photo || site.gallerySha !== form.sha) throw new Error(CHANGED);
  site.photos.splice(site.photos.indexOf(photo), 1);
  commit_(site, 'Delete photo: ' + photo.title, [photoList_(site)], photoFile_(photo));
  return 'Photo deleted. The website updates in about a minute.';
}

// Uploads an image for a post or the homepage and returns its address.
function uploadImage(form) {
  checkOwner_();
  var image = imageFile_(UPLOADS + '/' + new Date().toISOString().slice(0, 10), form.description, form.image);
  commit_(read_(), 'Add image: ' + form.description, [image]);
  return '/' + image.path;
}

/* Functions ending with "_" cannot be called from the page. */

var CHANGED = 'This was changed somewhere else after you opened it. Copy your text, reload the page and try again.';

// The contact form deployment is open to anyone and shares this code, so every
// admin function checks that the visitor is the owner.
function checkOwner_() {
  var user = Session.getActiveUser().getEmail();
  if (!user || user !== Session.getEffectiveUser().getEmail()) throw new Error('Not allowed.');
}

function checkTitleAndDate_(form) {
  form.title = String(form.title || '').replace(/\s+/g, ' ').trim();
  if (!form.title || !/^\d{4}-\d{2}-\d{2}$/.test(form.date)) throw new Error('Title and date are required.');
}

// Takes the name of a GoatCounter account or its full address.
function accountName_(text) {
  var name = String(text || '').trim().toLowerCase().replace(/^https?:\/\//, '').replace(/\.goatcounter\.com.*$/, '');
  if (!/^[a-z0-9-]*$/.test(name)) throw new Error('The GoatCounter account name can only have letters, numbers and dashes.');
  return name;
}

// Puts the addresses visitors came from together by website, most visits first.
function sources_(refs) {
  var counts = {};
  refs.forEach(function (ref) {
    var site = ref.name.replace(/^https?:\/\//, '').split('/')[0].replace(/^www\./, '');
    if (site === REPO) return; // from one page of the website to another
    if (!site) site = 'Direct or unknown';
    else if (/(^|\.)(linkedin\.com|lnkd\.in)$|^com\.linkedin\./.test(site)) site = 'LinkedIn';
    else if (/(^|\.)github\.com$/.test(site)) site = 'GitHub';
    else if (/^google\./.test(site)) site = 'Google';
    counts[site] = (counts[site] || 0) + ref.count;
  });
  return Object.keys(counts)
    .map(function (site) { return { name: site, count: counts[site] }; })
    .sort(function (a, b) { return b.count - a.count; })
    .slice(0, 8);
}

function slug_(text) {
  return text.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || String(Date.now());
}

function tidy_(text) {
  return String(text || '').replace(/\r\n/g, '\n').trim();
}

function find_(list, key, value) {
  return list.filter(function (item) { return item[key] === value; })[0];
}

function textFile_(path, text) {
  return { path: path, contents: Utilities.base64Encode(text, Utilities.Charset.UTF_8) };
}

function hasFile_(file) {
  return Boolean(file && file.getBytes && file.getBytes().length);
}

function imageFile_(start, name, file) {
  var ext = file.getName().split('.').pop().toLowerCase();
  if (['jpg', 'jpeg', 'png', 'webp', 'gif'].indexOf(ext) === -1) throw new Error('Use a JPG, PNG, WebP or GIF image.');
  // The time keeps the name unique, so browsers never show an old copy after a replacement.
  return {
    path: start + '-' + slug_(name) + '-' + Date.now().toString(36) + '.' + ext,
    contents: Utilities.base64Encode(file.getBytes())
  };
}

function photoList_(site) {
  return textFile_(GALLERY, JSON.stringify(site.photos, null, 2) + '\n');
}

// The image of a photo as a list of files to delete, empty when it has none here.
function photoFile_(photo) {
  return photo.image && photo.image.indexOf('/' + PHOTOS + '/') === 0 ? [{ path: photo.image.slice(1) }] : [];
}

function drafts_() {
  var saved  = PropertiesService.getUserProperties().getProperties();
  var drafts = [];
  Object.keys(saved).forEach(function (key) {
    var match = key.match(/^draft-(\d+)-0$/);
    if (!match) return;
    var text = '';
    for (var i = 0; saved['draft-' + match[1] + '-' + i]; i++) text += saved['draft-' + match[1] + '-' + i];
    var draft = JSON.parse(Utilities.newBlob(Utilities.base64Decode(text)).getDataAsString());
    draft.draft = match[1];
    drafts.push(draft);
  });
  return drafts.sort(function (a, b) { return b.draft - a.draft; });
}

function deleteDraft_(id) {
  var store = PropertiesService.getUserProperties();
  store.getKeys().forEach(function (key) {
    if (key.indexOf('draft-' + id + '-') === 0) store.deleteProperty(key);
  });
}

// Changes one line at the top of a post and keeps the others.
function setField_(head, key, value) {
  var line = new RegExp('^' + key + ':.*$', 'm');
  return line.test(head) ? head.replace(line, function () { return key + ': ' + value; }) : head + '\n' + key + ': ' + value;
}

function getField_(head, key) {
  var match = head.match(new RegExp('^' + key + ':[ \\t]*(.*?)[ \\t]*$', 'm'));
  var value = match ? match[1] : '';
  if (/^".*"$/.test(value)) return JSON.parse(value);
  if (/^'.*'$/.test(value)) return value.slice(1, -1).replace(/''/g, "'");
  return value;
}

function parsePost_(entry) {
  var text  = entry.object.text.replace(/\r\n/g, '\n');
  var parts = text.match(/^---\n([\s\S]*?)\n---(?:\n|$)([\s\S]*)$/) || [text, 'layout: post', text];
  return {
    path: POSTS + '/' + entry.name,
    sha: entry.oid,
    head: parts[1],
    title: getField_(parts[1], 'title'),
    date: getField_(parts[1], 'date').slice(0, 10) || entry.name.slice(0, 10),
    content: parts[2].trim()
  };
}

// Reads everything the admin page shows in one request.
function read_() {
  var repo = graphql_(
    'query($owner: String!, $name: String!, $branch: String!, $home: String!, $config: String!, $contact: String!, $posts: String!, $gallery: String!) {' +
    '  repository(owner: $owner, name: $name) {' +
    '    ref(qualifiedName: $branch) { target { oid } }' +
    '    home: object(expression: $home) { ... on Blob { oid text } }' +
    '    config: object(expression: $config) { ... on Blob { oid text } }' +
    '    contact: object(expression: $contact) { ... on Blob { oid text } }' +
    '    posts: object(expression: $posts) { ... on Tree { entries { name oid object { ... on Blob { text } } } } }' +
    '    gallery: object(expression: $gallery) { ... on Blob { oid text } }' +
    '  }' +
    '}',
    {
      owner: OWNER,
      name: REPO,
      branch: 'refs/heads/' + BRANCH,
      home: BRANCH + ':' + HOME,
      config: BRANCH + ':' + CONFIG,
      contact: BRANCH + ':' + CONTACT,
      posts: BRANCH + ':' + POSTS,
      gallery: BRANCH + ':' + GALLERY
    }
  ).repository;

  return {
    head: repo.ref.target.oid,
    home: { content: repo.home.text.replace(/\r\n/g, '\n'), sha: repo.home.oid },
    config: repo.config.text,
    contact: repo.contact.text.trim(),
    settingsSha: repo.config.oid + repo.contact.oid,
    posts: (repo.posts ? repo.posts.entries : [])
      .filter(function (entry) { return /\.(md|markdown)$/.test(entry.name); })
      .map(parsePost_)
      .sort(function (a, b) { return a.date < b.date ? 1 : -1; }),
    photos: repo.gallery ? JSON.parse(repo.gallery.text) : [],
    gallerySha: repo.gallery ? repo.gallery.oid : ''
  };
}

// Saves all files in a single commit, so the website never gets half of a change.
function commit_(site, message, additions, deletions) {
  graphql_(
    'mutation($input: CreateCommitOnBranchInput!) { createCommitOnBranch(input: $input) { commit { oid } } }',
    {
      input: {
        branch: { repositoryNameWithOwner: OWNER + '/' + REPO, branchName: BRANCH },
        message: { headline: message },
        fileChanges: { additions: additions, deletions: deletions || [] },
        expectedHeadOid: site.head
      }
    }
  );
}

function graphql_(query, variables) {
  var result = JSON.parse(github_('graphql', { query: query, variables: variables }));
  if (result.errors) throw new Error('GitHub: ' + result.errors[0].message);
  return result.data;
}

function github_(path, payload) {
  var response = UrlFetchApp.fetch('https://api.github.com/' + path, {
    method: 'post',
    contentType: 'application/json',
    headers: {
      Authorization: 'Bearer ' + PropertiesService.getScriptProperties().getProperty('GITHUB_TOKEN')
    },
    payload: JSON.stringify(payload),
    muteHttpExceptions: true
  });
  var text = response.getContentText();
  if (response.getResponseCode() >= 300) throw new Error('GitHub: ' + (JSON.parse(text).message || response.getResponseCode()));
  return text;
}

function goatcounter_(code, page, query) {
  var params = Object.keys(query).map(function (key) { return key + '=' + encodeURIComponent(query[key]); }).join('&');
  var url = 'https://' + code + '.goatcounter.com/api/v0/stats/' + page + '?' + params;
  var options = {
    contentType: 'application/json',
    headers: {
      Authorization: 'Bearer ' + PropertiesService.getScriptProperties().getProperty('GOATCOUNTER_TOKEN')
    },
    muteHttpExceptions: true
  };
  var response = UrlFetchApp.fetch(url, options);
  // GoatCounter takes 4 requests per second, so wait a moment after too many.
  if (response.getResponseCode() === 429) {
    Utilities.sleep(1500);
    response = UrlFetchApp.fetch(url, options);
  }
  var status = response.getResponseCode();
  if (status === 401 || status === 403) throw new Error('GoatCounter did not accept the token. Check GOATCOUNTER_TOKEN and its "Read statistics" permission.');
  if (status >= 300) throw new Error('GoatCounter did not send the numbers (error ' + status + '). Check the account name in Settings, or try again later.');
  return JSON.parse(response.getContentText());
}
