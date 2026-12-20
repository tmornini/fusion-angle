import type {
    Id,
    MemberId,
    MembershipProfileEntity,
} from '../../shared/types.ts';
import {
    ORGANIZATION_TWO,
    STARK_ORGANIZATION,
} from './seed-constants.ts';
import { seedAddress } from './seed-address.ts';

// The organization admin's title at each organization it
// holds a seat at: one person, two seats, two profiles
// (spec decision 13). Its identity's own title is
// neither.
const ORGANIZATION_ADMIN_TITLE_AT_STARK = 'Chief Executive Officer';
const ORGANIZATION_ADMIN_TITLE_AT_ORGANIZATION_TWO = 'Contractor';

export function organizationAdminTitleAt(organization: Id): string {
    switch (organization) {
        case STARK_ORGANIZATION:
            return ORGANIZATION_ADMIN_TITLE_AT_STARK;
        case ORGANIZATION_TWO:
            return ORGANIZATION_ADMIN_TITLE_AT_ORGANIZATION_TWO;
    }
    throw new Error(
        'the organization admin holds no seat at ' + organization,
    );
}

// The phone and bio the organization admin's seat at
// ORGANIZATION_TWO shows its members: one person, two
// seats, two member PII. Its name is the same at both.
export const ORGANIZATION_ADMIN_CONTACT_AT_ORGANIZATION_TWO: {
    readonly phone: string;
    readonly bio: string;
} = {
    phone: '+1 (555) 010-2400',
    bio: 'Advises on product strategy under contract.',
};

export type SeedHumanMember = Omit<
    MembershipProfileEntity,
    'id' | 'strengths'
> & {
    // The member's own id: its identity's, where the
    // profile's is its membership's name.
    id: MemberId;
    // Contact PII lives in the identity's PII document,
    // not the profile. The seed carries it here and the
    // writer routes it into the PII row.
    name: string;
    email: string;
    phone: string;
    bio: string;
    strengths: string[];
};

export function buildMembers():
    SeedHumanMember[] {
    return [
        {
            id: 'MQFcPtrZPIGjMCRAXtZUnA',
            name: 'Sarah Chen',
            email: seedAddress('sarah.chen'),
            title: 'Project Lead',
            department: 'Operations',
            strengths: [
                'Strategic Planning',
                'Team Leadership',
                'Risk Management',
            ],
            phone: '+1 (555) 201-3847',
            bio: 'Operations leader who'
                + ' thrives on aligning'
                + ' cross-functional teams'
                + ' around strategic goals.',
        },
        {
            id: 'VvzFEpfYONDAsCCwNlIFCQ',
            name: 'Mike Thompson',
            email: seedAddress('mike.thompson'),
            title: 'ML Engineer',
            department: 'Engineering',
            strengths: [
                'Machine Learning',
                'Python',
                'Data Architecture',
            ],
            phone: '+1 (555) 318-7642',
            bio: 'ML engineer focused on'
                + ' scalable data pipelines'
                + ' and production-grade'
                + ' model deployment.',
        },
        {
            id: 'zyGBRshxOnKHUfcyFRqowg',
            name: 'Jessica Park',
            email: seedAddress('jessica.park'),
            title: 'Data Scientist',
            department: 'Analytics',
            strengths: [
                'Statistical Analysis',
                'Visualization',
                'Predictive Modeling',
            ],
            phone: '+1 (555) 429-0153',
            bio: 'Data scientist passionate'
                + ' about turning complex'
                + ' datasets into actionable'
                + ' business insights.',
        },
        {
            id: 'DAjUkaBUIZbXSQeoLDZEXQ',
            name: 'David Martinez',
            email: seedAddress('david.martinez'),
            title: 'Backend Developer',
            department: 'Engineering',
            strengths: [
                'API Development',
                'Database Design',
                'System Integration',
            ],
            phone: '+1 (555) 537-8216',
            bio: 'Backend developer who'
                + ' builds reliable APIs'
                + ' and loves optimizing'
                + ' database performance.',
        },
        {
            id: 'CJrglMsNBxOWWfbihHQSeg',
            name: 'Emily Rodriguez',
            email: seedAddress('emily.rodriguez'),
            title: 'UX Designer',
            department: 'Design',
            strengths: [
                'User Research',
                'Prototyping',
                'Design Systems',
            ],
            phone: '+1 (555) 642-9374',
            bio: 'UX designer dedicated to'
                + ' crafting intuitive'
                + ' experiences grounded in'
                + ' user research.',
        },
        {
            id: 'IzdIgJaTTfIZQUudGcmdtA',
            name: 'Alex Kim',
            email: seedAddress('alex.kim'),
            title: 'Product Manager',
            department: 'Product',
            strengths: [
                'Roadmap Planning',
                'Stakeholder Management',
                'Agile Methods',
            ],
            phone: '+1 (555) 753-1048',
            bio: 'Product manager skilled at'
                + ' translating customer'
                + ' needs into clear'
                + ' roadmaps.',
        },
        {
            id: 'SsVAZghfSzMZRZmxNKIizw',
            name: 'Marcus Johnson',
            email: seedAddress('marcus.johnson'),
            title: 'manager',
            department: 'Product',
            strengths: [
                'Product Strategy',
                'Team Management',
            ],
            phone: '+1 (555) 864-2390',
            bio: 'Product strategy manager'
                + ' with a knack for'
                + ' spotting market gaps'
                + ' and coaching teams.',
        },
        {
            id: 'jrMOZzVdWXvLgMpcHoyBTw',
            name: 'David Kim',
            email: seedAddress('david.kim'),
            title: 'member',
            department: 'Engineering',
            strengths: [
                'Frontend Development',
                'React',
                'TypeScript',
            ],
            phone: '+1 (555) 975-4831',
            bio: 'Frontend developer who'
                + ' cares deeply about'
                + ' performance and'
                + ' accessible UI patterns.',
        },
        {
            id: 'RPzLGrWcstxLaHoBcViPLQ',
            name: 'Lisa Wang',
            email: seedAddress('lisa.wang'),
            title: 'viewer',
            department: 'Sales',
            strengths: [
                'Sales Strategy',
                'Client Relations',
            ],
            phone: '+1 (555) 086-5712',
            bio: 'Sales strategist who'
                + ' builds lasting client'
                + ' relationships through'
                + ' consultative selling.',
        },
        {
            id: 'ovKCDVqguNMVIiAyjSYeIg',
            name: 'James Miller',
            email: seedAddress('james.miller'),
            title: 'member',
            department: 'Engineering',
            strengths: [
                'Backend Development',
                'Python',
            ],
            phone: '+1 (555) 197-3064',
            bio: 'Backend engineer with'
                + ' strong Python skills'
                + ' and a focus on clean'
                + ' architecture.',
        },
        {
            id: 'XXZruirZyAOoRpNxaDnpSA',
            name: 'Tony Stark',
            email: seedAddress('tony.stark'),
            title: 'Admin',
            department: 'Product',
            strengths: [
                'Strategic Planning',
                'Data Analysis',
                'Stakeholder Management',
            ],
            phone: '+1 (555) 123-4567',
            bio: 'Passionate about building'
                + ' products that solve'
                + ' real problems.',
        },
    ];
}

// The zero-membership identity: login-capable (password
// credential, PII email) yet holding no seat anywhere —
// TEST-PLAN B25–B29 sign in as this identity to walk the
// boot/login org gate, and one seeded PENDING Stark
// invitation awaits it (seed-message-pairs.ts). NOT in
// buildMembers(): that loop seeds a membership per entry
// and assignOrganization is index-sensitive; this
// identity's whole point is the empty membership ledger.
export function buildUnaffiliatedIdentity():
    SeedHumanMember {
    return {
        id: '_CgIO8a_dKa_WNNUSWlA2A',
        name: 'Riley Okafor',
        email: seedAddress('riley.okafor'),
        title: 'Consultant',
        department: 'Advisory',
        strengths: [
            'Process Design',
            'Facilitation',
        ],
        phone: '+1 (555) 310-6642',
        bio: 'Independent consultant'
            + ' awaiting a first'
            + ' organization membership.',
    };
}
