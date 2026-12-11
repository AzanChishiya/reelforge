import { Link } from 'react-router-dom'
import { usePageMeta } from '@/lib/seo'
import { Button, EmptyState } from '@/components/ui'

export default function NotFoundPage() {
  usePageMeta({
    title: 'Page not found',
    description: 'That page does not exist on ReelForge.',
    noindex: true,
  })
  return (
    <div className="mx-auto max-w-xl py-16">
      <EmptyState
        icon="compass"
        title="That page is not here"
        description="The link may be old, or the item was removed from its source. Try discover or search."
        action={
          <div className="flex gap-2">
            <Link to="/">
              <Button>Go home</Button>
            </Link>
            <Link to="/discover">
              <Button variant="secondary">Discover</Button>
            </Link>
          </div>
        }
      />
    </div>
  )
}
