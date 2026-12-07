export interface GalleryItem {
    id: string;
    title: string;
    src: string;
    requiredFragments: number;
    isUnlocked: boolean; // Runtime state, derived from persistence
}

export const GALLERY_ITEMS: GalleryItem[] = [
    {
        id: 'img_001',
        title: 'Cyberpunk Girl',
        src: '/assets/art/01.jpg',
        requiredFragments: 2,
        isUnlocked: false
    },
    {
        id: 'img_002',
        title: 'Fantasy Forest',
        src: '/assets/art/02.jpg',
        requiredFragments: 5,
        isUnlocked: false
    },
    {
        id: 'img_003',
        title: 'Magical Evening',
        src: '/assets/art/03.jpg',
        requiredFragments: 10,
        isUnlocked: false
    }
];
