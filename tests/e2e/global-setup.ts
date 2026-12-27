import { runWp } from './wp-cli';

export const NOTE_FIXTURES = {
	published: [ 'e2e note 1', 'e2e note 2', 'e2e note 3', 'e2e note 4', 'e2e note 5' ],
	draft: 'e2e draft note',
};

export const SINGULAR_FIXTURES = [
	{ type: 'post', slug: 'e2e-single-post', title: 'e2e single post', body: 'Full body of the e2e single post, past any excerpt.' },
	{ type: 'page', slug: 'e2e-single-page', title: 'e2e single page', body: 'Full body of the e2e single page, past any excerpt.' },
];

// Create-if-missing by slug, so parallel or repeated runs never duplicate posts.
// Dates are minutes before now, so the fixtures are the newest posts on a fresh site.
const createNoteFixtures = `
$fixtures = json_decode( '${ JSON.stringify( NOTE_FIXTURES ) }', true );
$now      = current_time( 'timestamp' );
$posts    = array();
foreach ( $fixtures['published'] as $index => $title ) {
	$posts[] = array( $title, 'publish', $now - ( count( $fixtures['published'] ) - $index ) * 60 );
}
$posts[] = array( $fixtures['draft'], 'draft', $now );
foreach ( $posts as $post ) {
	$slug = sanitize_title( $post[0] );
	if ( get_page_by_path( $slug, OBJECT, 'post' ) ) {
		continue;
	}
	wp_insert_post( array(
		'post_title'   => $post[0],
		'post_name'    => $slug,
		'post_status'  => $post[1],
		'post_date'    => gmdate( 'Y-m-d H:i:s', $post[2] ),
		'post_excerpt' => 'Excerpt of ' . $post[0] . '.',
	) );
}
`;

// Dated 2001 so the single post never shows among the newest notes on the home page.
const createSingularFixtures = `
$fixtures = json_decode( '${ JSON.stringify( SINGULAR_FIXTURES ) }', true );
foreach ( $fixtures as $fixture ) {
	$slug = $fixture['slug'];
	if ( get_page_by_path( $slug, OBJECT, $fixture['type'] ) ) {
		continue;
	}
	wp_insert_post( array(
		'post_type'    => $fixture['type'],
		'post_title'   => $fixture['title'],
		'post_name'    => $slug,
		'post_status'  => 'publish',
		'post_date'    => '2001-01-01 00:00:00',
		'post_content' => '<!-- wp:paragraph --><p>' . $fixture['body'] . '</p><!-- /wp:paragraph -->',
		'post_excerpt' => 'Short excerpt only.',
	) );
}
`;

export default function globalSetup() {
	runWp( [ 'eval', createNoteFixtures + createSingularFixtures ] );
}
