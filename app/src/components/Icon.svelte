<script lang="ts">
  const paths = {
    attach: 'M10.500 4.500L5.700 9.300a1.400 1.400 0 0 0 2 2l5-5a2.800 2.800 0 0 0-4-4l-5.200 5.200a4.200 4.200 0 0 0 6 6l4-4',
    microphone: 'M8 1.500a2 2 0 0 0-2 2V8a2 2 0 0 0 4 0V3.500a2 2 0 0 0-2-2zM3.500 7.500a4.500 4.500 0 0 0 9 0M8 12v2.500',
    play: 'M4.500 2.500v11l9-5.500z',
    pause: 'M5.500 3v10M10.500 3v10',
    square: 'M4 4h8v8H4z',
    speaker: 'M2 6v4h2.500L8 13V3L4.500 6zM10.500 5.500a3.500 3.500 0 0 1 0 5M12.500 3.500a6.300 6.300 0 0 1 0 9',
    close: 'M4 4l8 8M12 4l-8 8',
    copy: 'M6 6h8v8H6zM3.5 10H2V2h8v1.500',
    check: 'M3 8.500l3.500 3.500L13 4.500',
    edit: 'M3 13l.7-3L10.500 3.200l2.300 2.300L6 12.300z',
    remove: 'M2.500 4.500h11M6 4.500V2.500h4v2M4 4.500l.6 9h6.800l.6-9',
    down: 'M4 6l4 4 4-4',
    right: 'M6 4l4 4-4 4',
    retry: 'M13 8a5 5 0 1 1-1.600-3.650M13.200 1.800v3.200H10',
  };
  let { name }: { name: keyof typeof paths } = $props();
</script>

<svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round" aria-hidden="true">
  <path d={paths[name]} />
</svg>
