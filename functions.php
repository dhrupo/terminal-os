<?php
/**
 * Terminal OS theme setup.
 *
 * @package terminal-os
 */

define( 'TERMINAL_OS_LIVE_URL', 'https://dhrupo.dev/' );

/**
 * Version a theme asset by its content, so CDN and browser caches fetch it again only when it changes.
 *
 * @param string $relative_path Asset path from the theme root.
 * @return string First 8 hex characters of the file's MD5, or '' when the file is unreadable.
 */
function terminal_os_asset_version( $relative_path ) {
	return substr( (string) md5_file( get_theme_file_path( $relative_path ) ), 0, 8 );
}

/**
 * Enqueue the site stylesheet.
 */
function terminal_os_enqueue_styles() {
	wp_enqueue_style(
		'terminal-os-site',
		get_theme_file_uri( 'assets/css/site.css' ),
		array(),
		terminal_os_asset_version( 'assets/css/site.css' )
	);
}
add_action( 'wp_enqueue_scripts', 'terminal_os_enqueue_styles' );

/**
 * Enqueue the theme toggle, site interactions, command palette and footer ticker.
 */
function terminal_os_enqueue_scripts() {
	foreach ( array( 'theme', 'app', 'palette', 'ticker' ) as $script_name ) {
		$script_path = 'assets/js/' . $script_name . '.js';
		wp_enqueue_script(
			'terminal-os-' . $script_name,
			get_theme_file_uri( $script_path ),
			array(),
			terminal_os_asset_version( $script_path ),
			array(
				'in_footer' => true,
				'strategy'  => 'defer',
			)
		);
	}
}
add_action( 'wp_enqueue_scripts', 'terminal_os_enqueue_scripts' );

/**
 * front-page.html renders only the Home page's content, so a latest-posts front page falls back to index.html.
 *
 * @param string[] $templates Template candidates.
 * @return string[]
 */
function terminal_os_skip_front_page_template_for_posts( $templates ) {
	return is_home() ? array() : $templates;
}
add_filter( 'frontpage_template_hierarchy', 'terminal_os_skip_front_page_template_for_posts' );

/**
 * Set data-theme before the stylesheet paints, so a saved light theme never flashes dark.
 */
function terminal_os_print_theme_script() {
	wp_print_inline_script_tag(
		"(function(){var saved=null;try{saved=localStorage.getItem('theme');}catch(e){}" .
		"var prefersDark=window.matchMedia&&window.matchMedia('(prefers-color-scheme: dark)').matches;" .
		"document.documentElement.setAttribute('data-theme',saved||(prefersDark?'dark':'light'));})();"
	);
}
add_action( 'wp_head', 'terminal_os_print_theme_script', 1 );

/**
 * Drop core's canonical on the home page; terminal_os_print_home_meta() prints the live one.
 */
function terminal_os_remove_core_canonical_on_home() {
	if ( is_front_page() ) {
		remove_action( 'wp_head', 'rel_canonical' );
	}
}
add_action( 'template_redirect', 'terminal_os_remove_core_canonical_on_home' );

/**
 * Person schema for the site owner.
 *
 * @return array
 */
function terminal_os_get_person_schema() {
	return array(
		'@context'      => 'https://schema.org',
		'@type'         => 'Person',
		'name'          => 'Niluthpal Purkayastha',
		'alternateName' => 'dhrupo',
		'jobTitle'      => 'Senior Software Engineer',
		'worksFor'      => array(
			'@type' => 'Organization',
			'name'  => 'WPManageNinja',
		),
		'url'           => TERMINAL_OS_LIVE_URL,
		'sameAs'        => array(
			'https://github.com/dhrupo',
			'https://linkedin.com/in/niluthpal-purkayastha',
			'https://profiles.wordpress.org/dhrupo/',
		),
	);
}

/**
 * Print the home page canonical, description, Open Graph tags and Person JSON-LD.
 */
function terminal_os_print_home_meta() {
	if ( ! is_front_page() ) {
		return;
	}

	$title       = 'Niluthpal Purkayastha (dhrupo) — Senior Software Engineer';
	$description = 'Senior Software Engineer at WPManageNinja. I build WordPress products used on 700K+ sites (Fluent Forms, Fluent Player) and small AI dev-tooling on the side.';
	$og_tags     = array(
		'og:title'        => $title,
		'og:description'  => 'WordPress products for 700K+ sites · AI dev-tooling on the side.',
		'og:url'          => TERMINAL_OS_LIVE_URL,
		'og:type'         => 'profile',
		'og:image'        => get_theme_file_uri( 'assets/img/og-cover.png' ),
		'og:image:width'  => '1200',
		'og:image:height' => '630',
	);

	printf( '<link rel="canonical" href="%s">' . "\n", esc_url( TERMINAL_OS_LIVE_URL ) );
	terminal_os_print_share_tags( $description, $og_tags );
	printf(
		'<script type="application/ld+json">%s</script>' . "\n",
		wp_json_encode( terminal_os_get_person_schema(), JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE )
	);
}
add_action( 'wp_head', 'terminal_os_print_home_meta' );

/**
 * No canonical here: core already prints one for single posts.
 */
function terminal_os_print_post_meta() {
	if ( ! is_singular( 'post' ) ) {
		return;
	}

	$post_id = get_queried_object_id();
	if ( post_password_required( $post_id ) ) {
		return;
	}

	$description = terminal_os_get_post_description( $post_id );
	$og_tags     = array(
		'og:title'       => get_the_title( $post_id ),
		'og:description' => $description,
		'og:url'         => get_permalink( $post_id ),
		'og:type'        => 'article',
		'og:image'       => get_the_post_thumbnail_url( $post_id, 'full' ),
	);

	terminal_os_print_share_tags( $description, $og_tags );
}
add_action( 'wp_head', 'terminal_os_print_post_meta' );

function terminal_os_get_post_description( $post_id ) {
	$post = get_post( $post_id );
	if ( has_excerpt( $post ) ) {
		return wp_strip_all_tags( $post->post_excerpt );
	}
	// Core's auto excerpt would run the_content inside <head> and end in a " [&hellip;]" read-more marker.
	// wpautop() alone keeps the_content's line breaks between blocks, so their words stay apart.
	return wp_trim_words( wpautop( excerpt_remove_footnotes( excerpt_remove_blocks( strip_shortcodes( $post->post_content ) ) ) ) );
}

function terminal_os_print_share_tags( $description, $og_tags ) {
	if ( '' !== $description ) {
		printf( '<meta name="description" content="%s">' . "\n", esc_attr( $description ) );
	}
	foreach ( array_filter( $og_tags ) as $property => $content ) {
		printf( '<meta property="%s" content="%s">' . "\n", esc_attr( $property ), esc_attr( $content ) );
	}
	echo '<meta name="twitter:card" content="summary_large_image">' . "\n";
}

/**
 * These boxes scroll sideways on posts; Tab must reach them so keyboard users can scroll a long code line or a wide table.
 * Only posts carry the theme's scroll-box and focus-ring styles, so pages stay as core renders them.
 */
function terminal_os_make_scroll_boxes_focusable( $block_content, $block ) {
	if ( ! is_singular( 'post' ) ) {
		return $block_content;
	}

	$processor = new WP_HTML_Tag_Processor( $block_content );
	if ( $processor->next_tag( 'core/code' === $block['blockName'] ? 'CODE' : 'FIGURE' ) ) {
		$processor->set_attribute( 'tabindex', '0' );
	}
	return $processor->get_updated_html();
}
add_filter( 'render_block_core/code', 'terminal_os_make_scroll_boxes_focusable', 10, 2 );
add_filter( 'render_block_core/table', 'terminal_os_make_scroll_boxes_focusable', 10, 2 );

/**
 * Use the theme favicon until a Site Icon is set.
 */
function terminal_os_print_fallback_favicon() {
	if ( has_site_icon() ) {
		return;
	}
	printf( '<link rel="icon" type="image/svg+xml" href="%s">' . "\n", esc_url( get_theme_file_uri( 'assets/img/favicon.svg' ) ) );
}
add_action( 'wp_head', 'terminal_os_print_fallback_favicon' );
