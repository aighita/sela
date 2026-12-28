import { Footer, Layout, Navbar } from 'nextra-theme-docs'
import { Head } from 'nextra/components'
import { getPageMap } from 'nextra/page-map'
import 'nextra-theme-docs/style.css'

export const metadata = {
  title: {
    default: 'Sela documentation',
    template: '%s | Sela documentation'
  },
  description: 'Sela implementation, operations, future improvements, promotion and revenue planning'
}

const navbar = <Navbar logo={<b>Sela</b>} />
const footer = <Footer>Sela documentation</Footer>

export default async function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en" dir="ltr" suppressHydrationWarning>
      <Head />
      <body>
        <Layout navbar={navbar} pageMap={await getPageMap()} footer={footer}>
          {children}
        </Layout>
      </body>
    </html>
  )
}
