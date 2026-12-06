import { agreementStaticParams } from '@/lib/agreement-routes'
import AgreementView from './AgreementView'

interface Props {
    params: Promise<{ slug?: string[] }>
}

// Route shells are always emitted, including when the database is unreachable.
export function generateStaticParams() {
    return agreementStaticParams()
}

export default async function AgreementPage({ params }: Props) {
    const { slug } = await params
    const slugPath = slug?.length ? slug.join('/') : 'index'
    return <AgreementView slugPath={slugPath} />
}
