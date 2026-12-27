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
	if ( $existing ) {
		WP_CLI::log( "Kept page /{$slug}/ (ID {$existing->ID})." );
		return $existing->ID;
	}

	$trashed_id = terminal_os_seed_find_trashed_page( $slug );
	if ( $trashed_id ) {
		WP_CLI::warning( "Skipped page /{$slug}/: it is in the trash (ID {$trashed_id}). Restore or empty it, then re-run." );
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

$terminal_os_home_id = terminal_os_seed_create_page(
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

if ( $terminal_os_home_id ) {
	update_option( 'show_on_front', 'page' );
	update_option( 'page_on_front', $terminal_os_home_id );
}
WP_CLI::success( 'Seed done.' );
