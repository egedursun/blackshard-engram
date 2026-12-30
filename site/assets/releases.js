(function (root) {
  var TAG = /^v\d/;
  var WORLD_TAG = /^world-v\d/;
  var PER_PAGE = 100;
  var MAX_PAGES = 5;

  function published(release, tag) {
    return !!release && !release.draft && !release.prerelease && tag.test(String(release.tag_name || ""));
  }

  function isBlackShard(release) {
    return published(release, TAG);
  }

  function isWorld(release) {
    return published(release, WORLD_TAG);
  }

  function first(list, accept) {
    var ok = accept || isBlackShard;
    for (var i = 0; i < (list || []).length; i++) {
      if (ok(list[i])) return list[i];
    }
    return null;
  }

  function latest(fetchPage, maxPages, accept) {
    var limit = maxPages || MAX_PAGES;
    function step(page) {
      return Promise.resolve(fetchPage(page)).then(function (list) {
        var items = Array.isArray(list) ? list : [];
        var found = first(items, accept);
        if (found) return found;
        if (items.length < PER_PAGE || page >= limit) return null;
        return step(page + 1);
      });
    }
    return step(1);
  }

  function latestWorld(fetchPage, maxPages) {
    return latest(fetchPage, maxPages, isWorld);
  }

  var api = {
    TAG: TAG,
    WORLD_TAG: WORLD_TAG,
    PER_PAGE: PER_PAGE,
    MAX_PAGES: MAX_PAGES,
    isBlackShard: isBlackShard,
    isWorld: isWorld,
    first: first,
    latest: latest,
    latestWorld: latestWorld,
  };
  if (typeof module === "object" && module && module.exports) module.exports = api;
  else root.BlackShardReleases = api;
})(typeof window !== "undefined" ? window : this);
