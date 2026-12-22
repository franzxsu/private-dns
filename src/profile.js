// The file an iPhone installs so that every app on it uses this DNS.
// Keys: https://github.com/apple/device-management/blob/release/mdm/profiles/com.apple.dnsSettings.managed.yaml
const esc = (s) => String(s).replace(/[<>&'"]/g, (c) => `&#${c.charCodeAt(0)};`);

// The same device always gets the same IDs, so installing again replaces the old profile instead of adding a second one.
async function uuid(seed) {
  const h = [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(seed)))].map((x) => x.toString(16).padStart(2, '0')).join('').toUpperCase();
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-5${h.slice(13, 16)}-A${h.slice(17, 20)}-${h.slice(20, 32)}`;
}

export async function profile({ host, key, slug, name }) {
  const id = `private-dns.${host}.${slug}`;
  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
	<key>PayloadContent</key>
	<array>
		<dict>
			<key>DNSSettings</key>
			<dict>
				<key>AllowFailover</key>
				<true/>
				<key>DNSProtocol</key>
				<string>HTTPS</string>
				<key>ServerURL</key>
				<string>${esc(`https://${host}/d/${key}/${slug}`)}</string>
			</dict>
			<key>PayloadDescription</key>
			<string>Sends DNS lookups from this device to your own server.</string>
			<key>PayloadDisplayName</key>
			<string>Private DNS</string>
			<key>PayloadIdentifier</key>
			<string>${esc(id)}.dns</string>
			<key>PayloadType</key>
			<string>com.apple.dnsSettings.managed</string>
			<key>PayloadUUID</key>
			<string>${await uuid(`${id}.dns`)}</string>
			<key>PayloadVersion</key>
			<integer>1</integer>
		</dict>
	</array>
	<key>PayloadDescription</key>
	<string>Blocks ads and trackers on ${esc(name)}. If the server can’t be reached, normal DNS is used until it’s back.</string>
	<key>PayloadDisplayName</key>
	<string>Private DNS</string>
	<key>PayloadIdentifier</key>
	<string>${esc(id)}</string>
	<key>PayloadOrganization</key>
	<string>Private DNS</string>
	<key>PayloadRemovalDisallowed</key>
	<false/>
	<key>PayloadType</key>
	<string>Configuration</string>
	<key>PayloadUUID</key>
	<string>${await uuid(id)}</string>
	<key>PayloadVersion</key>
	<integer>1</integer>
</dict>
</plist>
`;
}
