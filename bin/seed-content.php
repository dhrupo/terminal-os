<?php
/**
 * Create the site's starting content. Run with: wp eval-file bin/seed-content.php
 *
 * @package terminal-os
 */

/**
 * Join the content of registered block patterns, in order.
 *
 * @param string[] $pattern_slugs Pattern slugs.
 * @return string Block markup.
 */
function terminal_os_seed_join_patterns( array $pattern_slugs ) {
	$registry = WP_Block_Patterns_Registry::get_instance();
	$markup   = array();
	foreach ( $pattern_slugs as $pattern_slug ) {
		$pattern = $registry->get_registered( $pattern_slug );
		if ( ! $pattern ) {
			WP_CLI::error( "Pattern not registered: {$pattern_slug}. Is the terminal-os theme active?" );
		}
		$markup[] = trim( $pattern['content'] );
	}
	return implode( "\n\n", $markup );
}

/**
 * Find a trashed page that was published under the slug.
 *
 * @param string $slug Page slug.
 * @return int Page ID, or 0 when none.
 */
function terminal_os_seed_find_trashed_page( $slug ) {
	// Trashing renames the slug to "<slug>__trashed" and keeps the original in this meta.
	$trashed_ids = get_posts(
		array(
			'post_type'   => 'page',
			'post_status' => 'trash',
			'meta_key'    => '_wp_desired_post_slug', // phpcs:ignore WordPress.DB.SlowDBQuery.slow_db_query_meta_key
			'meta_value'  => $slug, // phpcs:ignore WordPress.DB.SlowDBQuery.slow_db_query_meta_value
			'fields'      => 'ids',
			'numberposts' => 1,
		)
	);
	return $trashed_ids ? (int) $trashed_ids[0] : 0;
}

/**
 * Create a published page unless one with the slug exists or sits in the trash.
 *
 * @param string $slug    Page slug.
 * @param string $title   Page title.
 * @param string $content Block markup.
 * @return int Page ID, or 0 when a trashed page holds the slug.
 */
function terminal_os_seed_create_page( $slug, $title, $content ) {
	$existing = get_page_by_path( $slug );
	// Core's page lookup also matches media files, which must never become the front or Posts page.
	if ( $existing && 'page' !== $existing->post_type ) {
		WP_CLI::warning( "Skipped page /{$slug}/: media file ID {$existing->ID} uses that slug. Change the file's slug and re-run." );
		return 0;
	}
	if ( $existing ) {
		WP_CLI::log( "Kept page /{$slug}/ (ID {$existing->ID})." );
		return $existing->ID;
	}

	$trashed_id = terminal_os_seed_find_trashed_page( $slug );
	if ( $trashed_id ) {
		WP_CLI::warning( "Skipped page /{$slug}/: it is in the trash (ID {$trashed_id}). Restore it and pick it in Settings > Reading, or empty the trash and re-run." );
		return 0;
	}

	$page_id = wp_insert_post(
		array(
			'post_type'    => 'page',
			'post_status'  => 'publish',
			'post_name'    => $slug,
			'post_title'   => $title,
			'post_content' => $content,
		),
		true
	);
	if ( is_wp_error( $page_id ) ) {
		WP_CLI::error( $page_id->get_error_message() );
	}
	WP_CLI::log( "Created page /{$slug}/ (ID {$page_id})." );
	return $page_id;
}

function terminal_os_seed_option_has_live_page( $option ) {
	return in_array( get_post_status( (int) get_option( $option ) ), array( 'publish', 'private' ), true );
}

// The seed runs on every wp-env start: only a Home page this run created becomes the front page, and never over a page already picked.
$terminal_os_home_existed = (bool) get_page_by_path( 'home' );
$terminal_os_home_id      = terminal_os_seed_create_page(
	'home',
	'Home',
	terminal_os_seed_join_patterns(
		array(
			'terminal-os/home-hero',
			'terminal-os/home-about',
			'terminal-os/home-work',
			'terminal-os/home-projects',
			'terminal-os/home-notes',
			'terminal-os/home-contact',
		)
	)
);

$terminal_os_front_page_picked = 'page' === get_option( 'show_on_front' ) && terminal_os_seed_option_has_live_page( 'page_on_front' );
$terminal_os_home_is_front     = $terminal_os_front_page_picked && (int) get_option( 'page_on_front' ) === $terminal_os_home_id;

if ( $terminal_os_home_id && ! $terminal_os_home_existed && ! $terminal_os_front_page_picked ) {
	update_option( 'show_on_front', 'page' );
	update_option( 'page_on_front', $terminal_os_home_id );
} elseif ( $terminal_os_home_id && ! $terminal_os_home_is_front ) {
	WP_CLI::log( 'Front page left as is; pick Home in Settings > Reading to show it.' );
}

if ( 'page' !== get_option( 'show_on_front' ) ) {
	WP_CLI::log( 'Posts page skipped: WordPress uses it only with a static front page.' );
} elseif ( terminal_os_seed_option_has_live_page( 'page_for_posts' ) ) {
	WP_CLI::log( 'Posts page left as is.' );
} else {
	$terminal_os_blog_id = terminal_os_seed_create_page( 'blog', 'Blog', '' );
	if ( 'publish' === get_post_status( $terminal_os_blog_id ) ) {
		update_option( 'page_for_posts', $terminal_os_blog_id );
	} elseif ( $terminal_os_blog_id ) {
		WP_CLI::warning( "Posts page not set: /blog/ (ID {$terminal_os_blog_id}) is not published. Publish it, or pick a page in Settings > Reading." );
	}
}
WP_CLI::success( 'Seed done.' );
