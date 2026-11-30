<script lang="ts">
  import { formatName, Person } from '@hcengineering/contact'
  import { getPersonByPersonRefStore } from '@hcengineering/contact-resources'
  import { Ref } from '@hcengineering/core'
  import { Label } from '@hcengineering/ui'
  import { onMount } from 'svelte'
  import love from '../../plugin'
  import { lk } from '../../utils'
  import {
    LocalParticipant,
    LocalTrackPublication,
    Participant,
    RemoteParticipant,
    RemoteTrack,
    RemoteTrackPublication,
    RoomEvent,
    Track
  } from 'livekit-client'

  export let hasActiveTrack: boolean = false
  export let showLocalTrack: boolean = true

  let activeTrack: Track | null = null
  let activeParticipant: Participant | null = null
  let screen: HTMLVideoElement

  $: personByRefStore = getPersonByPersonRefStore(
    activeParticipant != null ? [activeParticipant.identity as Ref<Person>] : []
  )
  $: person = activeParticipant != null ? $personByRefStore.get(activeParticipant.identity as Ref<Person>) : undefined
  $: sharerName = (person !== undefined ? person.name : activeParticipant?.name) ?? ''

  function trySetActiveTrack (track: Track | undefined, participant: Participant): boolean {
    if (track === undefined) return false
    if (track.kind !== Track.Kind.Video || track.source !== Track.Source.ScreenShare) return false
    if (activeTrack !== null) return activeTrack === track
    hasActiveTrack = true
    activeTrack = track
    activeParticipant = participant
    track.attach(screen)
    return true
  }

  function clearActiveTrack (track: Track | undefined): void {
    if (track !== activeTrack) return
    hasActiveTrack = false
    activeTrack?.detach(screen)
    activeTrack = null
    activeParticipant = null
  }

  function onTrackSubscribed (
    track: RemoteTrack,
    publication: RemoteTrackPublication,
    participant: RemoteParticipant
  ): void {
    trySetActiveTrack(track, participant)
  }

  function onTrackUnsubscribed (
    track: RemoteTrack,
    publication: RemoteTrackPublication,
    participant: RemoteParticipant
  ): void {
    clearActiveTrack(track)
  }

  function onLocalTrackPublished (publication: LocalTrackPublication, participant: LocalParticipant): void {
    trySetActiveTrack(publication.track, participant)
  }

  function onLocalTrackUnpublished (publication: LocalTrackPublication, participant: LocalParticipant): void {
    clearActiveTrack(publication.track)
  }

  function findActiveShare (): void {
    for (const participant of lk.remoteParticipants.values()) {
      for (const publication of participant.trackPublications.values()) {
        if (trySetActiveTrack(publication.track, participant)) return
      }
    }
    if (showLocalTrack) {
      for (const publication of lk.localParticipant.trackPublications.values()) {
        if (trySetActiveTrack(publication.track, lk.localParticipant)) return
      }
    }
  }

  function onDisconnected (): void {
    clearActiveTrack(activeTrack ?? undefined)
  }

  onMount(() => {
    lk.on(RoomEvent.Connected, findActiveShare)
    lk.on(RoomEvent.Disconnected, onDisconnected)
    lk.on(RoomEvent.TrackSubscribed, onTrackSubscribed)
    lk.on(RoomEvent.TrackUnsubscribed, onTrackUnsubscribed)
    if (showLocalTrack) {
      lk.on(RoomEvent.LocalTrackPublished, onLocalTrackPublished)
      lk.on(RoomEvent.LocalTrackUnpublished, onLocalTrackUnpublished)
    }
    findActiveShare()

    return () => {
      activeTrack?.detach(screen)
      lk.off(RoomEvent.Connected, findActiveShare)
      lk.off(RoomEvent.Disconnected, onDisconnected)
      lk.off(RoomEvent.TrackSubscribed, onTrackSubscribed)
      lk.off(RoomEvent.TrackUnsubscribed, onTrackUnsubscribed)
      if (showLocalTrack) {
        lk.off(RoomEvent.LocalTrackPublished, onLocalTrackPublished)
        lk.off(RoomEvent.LocalTrackUnpublished, onLocalTrackUnpublished)
      }
    }
  })
</script>

<video class="screen" bind:this={screen} autoplay playsinline muted></video>
{#if activeParticipant != null && sharerName !== ''}
  <div class="label overflow-label">
    <Label label={love.string.ScreenSharedBy} params={{ name: formatName(sharerName) }} />
  </div>
{/if}

<style lang="scss">
  .screen {
    object-fit: contain;
    max-width: 100%;
    max-height: 100%;
    height: 100%;
    width: 100%;
    border-radius: 0.75rem;
  }
  .label {
    position: absolute;
    top: 0.5rem;
    left: 0.5rem;
    padding: 0.25rem 0.5rem;
    max-width: calc(100% - 1rem);
    font-weight: 500;
    font-size: 0.75rem;
    line-height: 1rem;
    color: var(--theme-heading);
    background-color: var(--theme-surface);
    border-radius: 0.5rem;
    backdrop-filter: blur(3px);
    pointer-events: none;
  }
</style>
