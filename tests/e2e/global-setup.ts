import { execFileSync } from 'node:child_process';

export const NOTE_FIXTURES = {
	published: [ 'e2e note 1', 'e2e note 2', 'e2e note 3', 'e2e note 4', 'e2e note 5' ],
	draft: 'e2e draft note',
};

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

export default function globalSetup() {
	execFileSync( 'npx', [ 'wp-env', 'run', 'cli', 'wp', 'eval', createNoteFixtures ], {
		stdio: 'pipe',
		env: { ...process.env, NODE_OPTIONS: '--dns-result-order=ipv4first --no-network-family-autoselection' },
	} );
}
