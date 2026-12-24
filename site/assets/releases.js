(function (root) {
  var TAG = /^v\d/;
  var PER_PAGE = 100;
  var MAX_PAGES = 5;

  function isBlackShard(release) {
    return !!release && !release.draft && !release.prerelease && TAG.test(String(release.tag_name || ""));
  }

  function first(list) {
    for (var i = 0; i < (list || []).length; i++) {
      if (isBlackShard(list[i])) return list[i];
    }
    return null;
  }

  function latest(fetchPage, maxPages) {
    var limit = maxPages || MAX_PAGES;
    function step(page) {
      return Promise.resolve(fetchPage(page)).then(function (list) {
        var items = Array.isArray(list) ? list : [];
        var found = first(items);
        if (found) return found;
        if (items.length < PER_PAGE || page >= limit) return null;
        return step(page + 1);
      });
    }
    return step(1);
  }

  var api = { TAG: TAG, PER_PAGE: PER_PAGE, MAX_PAGES: MAX_PAGES, isBlackShard: isBlackShard, first: first, latest: latest };
  if (typeof module === "object" && module && module.exports) module.exports = api;
  else root.BlackShardReleases = api;
})(typeof window !== "undefined" ? window : this);
