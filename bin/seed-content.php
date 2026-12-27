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
 * Create a published page unless one with the slug exists.
 *
 * @param string $slug    Page slug.
 * @param string $title   Page title.
 * @param string $content Block markup.
 * @return int Page ID.
 */
function terminal_os_seed_create_page( $slug, $title, $content ) {
	$existing = get_page_by_path( $slug );
	if ( $existing ) {
		WP_CLI::log( "Kept page /{$slug}/ (ID {$existing->ID})." );
		return $existing->ID;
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

update_option( 'show_on_front', 'page' );
update_option( 'page_on_front', $terminal_os_home_id );
WP_CLI::success( 'Seed done.' );
