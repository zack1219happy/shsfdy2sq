type CollectionRef = { authorId: string; prefix: string }

export function plazaArticleHref(slug: string, collection?: CollectionRef): string {
  const query = new URLSearchParams({slug})
  if(collection?.authorId && collection.prefix){
    query.set('from','collection')
    query.set('collection_author_id',collection.authorId)
    query.set('collection_prefix',collection.prefix)
  }
  return '/plaza/post?'+query.toString()
}

export function plazaCollectionHref(authorId: string, prefix: string): string {
  return authorId && prefix ? '/plaza/collection?'+new URLSearchParams({author_id:authorId,prefix}).toString() : '/plaza'
}
