'use client'

import { errorMessage, showErrorToast } from '@/lib/toast'
import { sharedIntentQueue, voteCounts } from '@/lib/intent-queue'
import { getSession, getSessionIdentity } from '@/lib/auth'

import { useEffect, useLayoutEffect, useRef, useState, type Dispatch, type SetStateAction } from 'react'

export type VoteType = 'up' | 'down'
type Vote = VoteType | null

interface OptimisticVoteOptions<T> {
    scope: string
    queueKey?: string
    item: T | null
    setItem: Dispatch<SetStateAction<T | null>>
    myVote: Vote
    setMyVote: Dispatch<SetStateAction<Vote>>
    getId: (item: T) => string
    readCounts: (item: T) => { up: number; down: number }
    writeCounts: (item: T, counts: { up: number; down: number }) => T
    vote: (id: string, type: VoteType) => Promise<unknown>
    removeVote: (id: string) => Promise<unknown>
    readServer: () => Promise<{ item: T; vote: Vote } | null>
}

type Counts = {up:number;down:number}
type VoteDetails = {counts:Counts;vote:Vote}

export function useOptimisticVote<T>(options: OptimisticVoteOptions<T>) {
    const queue=sharedIntentQueue<Vote>(options.scope,getSession()?.userId,getSessionIdentity())
    const id=options.item?options.getId(options.item):null
    const key=options.queueKey??id
    const latest=useRef(options)
    useLayoutEffect(()=>{latest.current=options},[options])
    const [preview,setPreview]=useState<{id:string;vote:Vote}|null>(null)
    useEffect(()=>{
        if(!key || !id)return
        return queue.observe(key,(desired,confirmed,pending,details)=>{
            setPreview(pending?{id,vote:desired}:null)
            if(pending)return
            const current=latest.current
            if(!current.item||current.getId(current.item)!==id)return
            const canonical=details as VoteDetails|undefined
            const counts=canonical?.vote===confirmed?canonical.counts:voteCounts(current.readCounts(current.item),current.myVote,confirmed)
            current.setItem(item=>item&&current.getId(item)===id?current.writeCounts(item,counts):item)
            current.setMyVote(confirmed)
        })
    },[queue,id,key])
    const displayedVote=preview?.id===id?preview.vote:options.myVote
    const displayedCounts=options.item?voteCounts(options.readCounts(options.item),options.myVote,displayedVote):{up:0,down:0}
    const handleVote=(type:VoteType)=>{
        const {item,myVote,getId,vote,removeVote,readServer,readCounts}=options
        const session=getSession()
        if(!item||!session)return
        const targetId=getId(item)
        let canonical:VoteDetails|undefined
        queue.change(options.queueKey??targetId,myVote,current=>current===type?null:type,{
            canContinue:()=>getSession()?.userId===session.userId&&getSessionIdentity()===getSessionIdentity(session),
            commit:async(_from,target)=>{
                canonical=undefined
                if(target===null)await removeVote(targetId)
                else await vote(targetId,target)
                return target
            },
            read:async()=>{
                const result=await readServer()
                if(!result||getId(result.item)!==targetId)throw new Error('投票状态不可用')
                canonical={counts:readCounts(result.item),vote:result.vote}
                return result.vote
            },
            details:()=>canonical,
            publish:()=>{},
            onError:e=>showErrorToast(errorMessage(e,'投票失败，请重试')),
        })
    }
    return {handleVote,displayedVote,displayedCounts}
}
