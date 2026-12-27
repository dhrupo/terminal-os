<?php
/**
 * Terminal OS theme setup.
 *
 * @package terminal-os
 */

define( 'TERMINAL_OS_LIVE_URL', 'https://dhrupo.dev/' );

/**
 * Enqueue the site stylesheet.
 */
function terminal_os_enqueue_styles() {
	wp_enqueue_style(
		'terminal-os-site',
		get_theme_file_uri( 'assets/css/site.css' ),
		array(),
		wp_get_theme()->get( 'Version' )
	);
}
add_action( 'wp_enqueue_scripts', 'terminal_os_enqueue_styles' );

/**
 * Enqueue the theme toggle, site interactions, command palette and footer ticker.
 */
function terminal_os_enqueue_scripts() {
	$version = wp_get_theme()->get( 'Version' );
	foreach ( array( 'theme', 'app', 'palette', 'ticker' ) as $script_name ) {
		wp_enqueue_script(
			'terminal-os-' . $script_name,
			get_theme_file_uri( 'assets/js/' . $script_name . '.js' ),
			array(),
			$version,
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
	printf( '<meta name="description" content="%s">' . "\n", esc_attr( $description ) );
	foreach ( $og_tags as $property => $content ) {
		printf( '<meta property="%s" content="%s">' . "\n", esc_attr( $property ), esc_attr( $content ) );
	}
	echo '<meta name="twitter:card" content="summary_large_image">' . "\n";
	printf(
		'<script type="application/ld+json">%s</script>' . "\n",
		wp_json_encode( terminal_os_get_person_schema(), JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE )
	);
}
add_action( 'wp_head', 'terminal_os_print_home_meta' );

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
