'use client';

import type { ComponentProps } from 'react';

import { Link, usePathname } from '@/i18n/navigation';

import { pageHref } from './link-query';
import { WithQuery } from './with-query';

type Props = Omit<ComponentProps<typeof Link>, 'href'> & { href: string };

/** A link to another page that keeps the chosen dataset. */
export function SiteLink({ href, ...props }: Props) {
  return <WithQuery>{(query) => <Link href={pageHref(href, query)} {...props} />}</WithQuery>;
}

/** A header link that marks itself as the current page. */
export function NavLink(props: Props) {
  const pathname = usePathname();
  const current = pathname === props.href || pathname.startsWith(`${props.href}/`);
  return <SiteLink aria-current={current ? 'page' : undefined} {...props} />;
}
