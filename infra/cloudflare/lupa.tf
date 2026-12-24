# The address and the bot check of https://lupa.superseb.xyz (plan 13, M6.2).
#
# A draft: nothing here applies it. It goes, as it is, into the Terraform configuration that manages the
# zone, beside the variables it uses (cloudflare_zone_id, cloudflare_account_id) and with its provider,
# cloudflare/cloudflare ~> 5.24. docs/launch.md has the steps.

resource "cloudflare_dns_record" "lupa" {
  zone_id = var.cloudflare_zone_id
  name    = "lupa.superseb.xyz"
  type    = "CNAME"
  # The target Vercel gives this project: `vercel domains verify lupa.superseb.xyz`.
  content = "cfb00f423aa70f57.vercel-dns-017.com"
  ttl     = 1 # Automatic TTL
  # DNS only. Behind Cloudflare's proxy, Vercel can't renew the certificate by itself, and every visitor
  # would come from Cloudflare's addresses, which the limits per visitor count by.
  proxied = false
  comment = "Managed by Terraform"
}

resource "cloudflare_turnstile_widget" "lupa" {
  account_id = var.cloudflare_account_id
  name       = "lupa"
  domains    = ["lupa.superseb.xyz"]
  mode       = "managed"
}

# Public: it is in the page. It becomes NEXT_PUBLIC_TURNSTILE_SITE_KEY.
output "lupa_turnstile_site_key" {
  description = "Site key of Lupa's Turnstile widget"
  value       = cloudflare_turnstile_widget.lupa.sitekey
}

# Secret: it becomes TURNSTILE_SECRET_KEY, entered by hand. Terraform keeps it in its state too.
output "lupa_turnstile_secret_key" {
  description = "Secret key of Lupa's Turnstile widget"
  value       = cloudflare_turnstile_widget.lupa.secret
  sensitive   = true
}
