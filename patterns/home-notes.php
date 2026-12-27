<?php
/**
 * Title: Home notes
 * Slug: terminal-os/home-notes
 * Categories: query
 */
?>
<!-- wp:group {"tagName":"section","anchor":"notes","className":"section","layout":{"type":"default"}} -->
<section id="notes" class="wp-block-group section"><!-- wp:heading {"className":"cmd"} -->
<h2 class="wp-block-heading cmd"><span class="prompt">~</span> <span class="verb">ls</span> ./notes/</h2>
<!-- /wp:heading -->

<!-- wp:paragraph {"className":"muted"} -->
<p class="muted">// short essays on plugin engineering &amp; AI dev tooling</p>
<!-- /wp:paragraph -->

<!-- wp:query {"queryId":1,"query":{"perPage":4,"pages":0,"offset":0,"postType":"post","order":"desc","orderBy":"date","author":"","search":"","exclude":[],"sticky":"","inherit":false}} -->
<div class="wp-block-query"><!-- wp:post-template {"className":"notes-list"} -->
<!-- wp:group {"className":"note","layout":{"type":"default"}} -->
<div class="wp-block-group note"><!-- wp:post-date {"className":"note-meta note-date"} /-->

<!-- wp:post-title {"level":4,"isLink":true} /-->

<!-- wp:post-excerpt /--></div>
<!-- /wp:group -->
<!-- /wp:post-template --></div>
<!-- /wp:query -->

<!-- wp:paragraph {"className":"notes-all"} -->
<p class="notes-all"><a href="/blog/">cd ./blog/ — all posts →</a></p>
<!-- /wp:paragraph --></section>
<!-- /wp:group -->
